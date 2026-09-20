import { onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import { loadMonaco } from './monacoLoader';
import { createEditorCore } from './editorCore';
import { createLanguageService, normalizeLanguage } from './languageJsTs';
import { createCompiler } from './compiler';
import { createPreviewSandbox } from './preview';
import { createId, debounce } from './utils';
import { format, t } from './i18nZhCN';
import { consoleText, type ConsoleRow, type PanelProblem, type PanelStatus, type StatusTone } from './presentation';

interface LibraryEntry {
  id: string;
  name: string;
  content: string;
  enabled: boolean;
  filePath?: string;
}
export interface CodeTipOptions {
  editorHost(): HTMLElement | null;
  previewHost(): HTMLElement | null;
  language?: string;
  initialCode?: string;
  libs?: unknown;
  loadBuiltinLib?: boolean;
  autoRunOnInit?: boolean;
  mode?: 'bundle' | 'transpile';
}

const DEFAULT_JS = `/**
 * @param {number[]} values
 * @returns {number}
 */
function sum(values) {
  return values.reduce((acc, item) => acc + item, 0);
}

const list = [1, 2, 3, 4];
console.log("sum =", sum(list));`;
const DEFAULT_TS = `type DemoUser = {
  id: number;
  name: string;
};

async function boot() {
  const value = await magicBolt("preview-target", { retries: 1 });
  const user: DemoUser = { id: value, name: "CodeTip" };
  console.log("user", user, toolkit.sum(user.id, 8));
}

boot();`;

export function normalizeLibEntries(libs: unknown): LibraryEntry[] {
  const values: unknown[] = Array.isArray(libs) ? libs : libs == null ? [] : [libs];
  return values.filter((value): value is { content: string } =>
    !!value && typeof value === 'object' && 'content' in value && typeof value.content === 'string'
  ).map((value, index) => {
    const item = value as Record<string, unknown>;
    return {
      id: String(item.id || `lib-${index + 1}`),
      name: String(item.name || `custom-${index + 1}.d.ts`),
      content: value.content,
      enabled: item.enabled !== false,
      filePath: String(item.filePath || '')
    };
  });
}

interface Diagnostic {
  category?: string; message?: string; line?: number; column?: number;
  endLine?: number; endColumn?: number; code?: string | number;
}
function compilerProblem(item: Diagnostic, fallback: string): PanelProblem {
  return {
    source: t('compiler.sourceCompiler'), severity: item.category === 'warning' ? 'warning' : fallback,
    message: item.message || 'Compiler message', line: item.line || 0, column: item.column || 0,
    endLine: item.endLine || 0, endColumn: item.endColumn || 0, code: item.code || '',
    explain: `${t('diagnostics.tsOriginal')}：${item.message || ''}`
  };
}
function runtimeProblem(value: unknown): PanelProblem {
  const payload = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    source: t('compiler.sourceRuntime'), severity: 'error',
    message: String(payload.message || 'Runtime error'), line: Number(payload.lineno) || 0,
    column: Number(payload.colno) || 0, code: '', explain: String(payload.stack || '')
  };
}
function errorProblem(error: unknown, source: string): PanelProblem {
  return { source, severity: 'error', message: error instanceof Error ? error.message : String(error), line: 0, column: 0, code: '' };
}

async function loadBuiltinSampleLib(): Promise<LibraryEntry | null> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}editors/assets/code_tip/dts/sample-api.d.ts`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { id: 'builtin-sample-api', name: 'sample-api.d.ts', content: await response.text(), enabled: true };
  } catch (error) {
    console.warn('CodeTip: failed to load builtin sample-api.d.ts', error);
    return null;
  }
}

export function useCodeTip(options: CodeTipOptions) {
  const language = normalizeLanguage(options.language);
  const status = reactive<PanelStatus>({ message: t('editor.statusReady'), tone: 'idle' });
  const runtimeStatus = reactive<PanelStatus>({ message: t('preview.statusIdle'), tone: 'idle' });
  const problems = shallowRef<PanelProblem[]>([]);
  const consoleRows = ref<ConsoleRow[]>([]);
  const api = shallowRef<ReturnType<typeof createApi> | null>(null);
  const active = shallowRef(true);
  let diagnostics: PanelProblem[] = [], compileProblems: PanelProblem[] = [];
  let warnings: PanelProblem[] = [], runtimeProblems: PanelProblem[] = [];
  let disposed = false, sequence = 0, consoleId = 0;
  let core: ReturnType<typeof createEditorCore> | undefined;
  let service: ReturnType<typeof createLanguageService> | undefined;
  let compiler: ReturnType<typeof createCompiler> | undefined;
  let preview: ReturnType<typeof createPreviewSandbox> | undefined;
  let diagnosticSubscription: { dispose(): void } | undefined;
  const libraries: Record<'builtin' | 'external' | 'typeLibrary' | 'mapping' | 'manual', LibraryEntry[]> = {
    builtin: [], external: normalizeLibEntries(options.libs), typeLibrary: [], mapping: [], manual: []
  };
  let resolveReady!: () => void;
  let rejectReady!: (error: unknown) => void;
  const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const scheduleCompile = debounce(() => { void compileAndRun('blur'); }, 300);
  const setStatus = (message: string, tone: StatusTone): void => { Object.assign(status, { message, tone }); };
  const setRuntime = (message: string, tone: StatusTone): void => { Object.assign(runtimeStatus, { message, tone }); };
  const mergedProblems = (): PanelProblem[] => [...diagnostics, ...compileProblems, ...warnings, ...runtimeProblems];

  function flushProblems(): void {
    if (disposed) return;
    const current = mergedProblems();
    problems.value = current;
    const errors = current.filter(item => item.severity === 'error').length;
    const warningCount = current.filter(item => item.severity === 'warning').length;
    if (errors) setStatus(format(t('editor.statusProblems'), { errors, warnings: warningCount }), 'error');
    else if (warningCount) setStatus(format(t('editor.statusWarnings'), { warnings: warningCount }), 'warn');
    else setStatus(t('editor.statusReady'), 'ok');
  }
  function clearProblems(): void {
    compileProblems = []; warnings = []; runtimeProblems = [];
    flushProblems();
  }
  function clearConsole(): void { consoleRows.value = []; }

  async function compileAndRun(trigger: string): Promise<void> {
    if (disposed || !core || !compiler || !preview) return;
    const seq = ++sequence;
    const source = core.editor.getValue();
    compileProblems = []; warnings = []; runtimeProblems = [];
    setStatus(t(trigger === 'manual' ? 'editor.statusCompilingManual' : 'editor.statusCompiling'), 'busy');
    setRuntime(t('preview.statusCompiling'), 'busy');
    problems.value = mergedProblems();
    let output: Awaited<ReturnType<typeof compiler.compile>>;
    try {
      output = await compiler.compile({ language, code: source, mode: options.mode === 'bundle' ? 'bundle' : 'transpile', sourceMap: true });
    } catch (error) {
      if (disposed || seq !== sequence) return;
      compileProblems = [errorProblem(error, t('compiler.sourceCompiler'))];
      flushProblems();
      setRuntime(t('preview.statusCompileFailed'), 'error');
      return;
    }
    if (disposed || seq !== sequence) return;
    compileProblems = (output.errors || []).map(item => compilerProblem(item, 'error'));
    warnings = (output.warnings || []).map(item => compilerProblem(item, 'warning'));
    flushProblems();
    if (compileProblems.some(item => item.severity === 'error')) {
      setRuntime(t('preview.statusCompileFailed'), 'error');
      return;
    }
    try {
      await preview.run(output.code || '');
    } catch (error) {
      if (disposed || seq !== sequence) return;
      runtimeProblems = [errorProblem(error, t('compiler.sourceRuntime'))];
      flushProblems();
      setRuntime(t('preview.statusPreviewFailed'), 'error');
      return;
    }
    if (disposed || seq !== sequence) return;
    const current = mergedProblems();
    if (current.some(item => item.severity === 'error')) flushProblems();
    else setStatus(t(current.length ? 'editor.statusPreviewUpdatedWithWarnings' : 'editor.statusPreviewUpdated'), current.length ? 'warn' : 'ok');
  }

  function setTypeLibraries(value: unknown): void {
    libraries.typeLibrary = normalizeLibEntries(value);
    service?.setExtraLibs('type-library', libraries.typeLibrary);
  }
  function setMappingDts(content: string, fileName = '__mapping__.d.ts'): void {
    const text = String(content || '').trim();
    libraries.mapping = text ? [{ id: 'mapping-dts', name: fileName, content: text, enabled: true }] : [];
    service?.setExtraLibs('type-mapping', libraries.mapping);
  }
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    sequence++;
    scheduleCompile.cancel();
    diagnosticSubscription?.dispose();
    preview?.dispose();
    compiler?.dispose();
    service?.dispose();
    core?.dispose();
    api.value = null;
    active.value = false;
  }
  function createApi(monaco: Awaited<ReturnType<typeof loadMonaco>>) {
    const editorCore = core, languageService = service;
    if (!editorCore || !languageService) throw new Error('CodeTip is not initialized');
    return {
      monaco, editor: editorCore.editor, model: editorCore.model,
      run: () => compileAndRun('manual'),
      addLib(value: unknown) {
        const [lib] = normalizeLibEntries(value);
        if (!lib) return { dispose() {} };
        const id = value && typeof value === 'object' && 'id' in value && value.id ? String(value.id) : createId('manual-lib');
        libraries.manual = [...libraries.manual, { ...lib, id }];
        languageService.setExtraLibs('manual', libraries.manual);
        return { dispose() {
          libraries.manual = libraries.manual.filter(item => item.id !== id);
          if (!disposed) languageService.setExtraLibs('manual', libraries.manual);
        } };
      },
      setExternalLibs(value: unknown) {
        libraries.external = normalizeLibEntries(value);
        languageService.setExtraLibs('external', libraries.external);
      },
      setTypeLibraries,
      refreshTypeLibraries() {
        languageService.setExtraLibs('type-library', libraries.typeLibrary);
        languageService.setExtraLibs('type-mapping', libraries.mapping);
      },
      setMappingDts,
      registerCompletionProvider: languageService.registerCompletionProvider,
      getValue: () => editorCore.editor.getValue(),
      setValue: (value: unknown) => editorCore.editor.setValue(String(value || '')),
      dispose
    };
  }
  async function initialize(): Promise<void> {
    const monaco = await loadMonaco();
    if (disposed) return;
    const editorHost = options.editorHost(), previewHost = options.previewHost();
    if (!editorHost || !previewHost) throw new Error('CodeTip editor hosts are not mounted');
    core = createEditorCore({
      monaco, mount: editorHost, language,
      initialCode: typeof options.initialCode === 'string' ? options.initialCode : language === 'typescript' ? DEFAULT_TS : DEFAULT_JS,
      onBlur: scheduleCompile,
      onFocus: () => setStatus(t('editor.statusEditing'), 'busy'),
      onChange: () => { runtimeProblems = []; },
      onRunShortcut: () => { void compileAndRun('shortcut'); }
    });
    service = createLanguageService({ monaco, language, model: core.model, libs: [] });
    compiler = createCompiler();
    const builtin = options.loadBuiltinLib === false ? null : await loadBuiltinSampleLib();
    if (disposed) return;
    libraries.builtin = builtin ? [builtin] : [];
    for (const [group, values] of Object.entries(libraries)) {
      service.setExtraLibs(group === 'typeLibrary' ? 'type-library' : group === 'mapping' ? 'type-mapping' : group, values);
    }
    diagnosticSubscription = service.observeDiagnostics(items => { diagnostics = items; flushProblems(); });
    preview = createPreviewSandbox({
      mount: previewHost,
      onMessage(message) {
        if (disposed) return;
        switch (message.type) {
          case 'sandbox-ready': setRuntime(t('preview.statusSandboxReady'), 'ok'); break;
          case 'console-clear': clearConsole(); break;
          case 'console':
            consoleRows.value.push({
              id: ++consoleId, level: message.payload.level || 'log', text: consoleText(message.payload.args || [])
            });
            break;
          case 'run-start': setRuntime(t('preview.statusRunning'), 'busy'); break;
          case 'run-success': setRuntime(t('preview.statusUpdated'), 'ok'); break;
          case 'run-fail': setRuntime(t('preview.statusExecutionFailed'), 'error'); break;
          case 'runtime-error':
            runtimeProblems = [runtimeProblem(message.payload)];
            setRuntime(t('preview.statusRuntimeError'), 'error');
            flushProblems();
            break;
        }
      }
    });
    api.value = createApi(monaco);
    if (options.autoRunOnInit !== false) void compileAndRun('init');
  }
  onMounted(() => {
    void initialize().then(resolveReady, error => {
      dispose();
      rejectReady(error);
    });
  });
  onBeforeUnmount(() => { dispose(); resolveReady(); });
  return {
    language, status, runtimeStatus, problems, consoleRows, api, ready, active,
    run: () => compileAndRun('manual'), clearProblems, clearConsole, setTypeLibraries, setMappingDts
  };
}
