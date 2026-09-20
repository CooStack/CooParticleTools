import { createId, sanitizeFileName, toArray } from "./utils.ts";
import { t } from "./i18nZhCN.ts";
import type {
  CodeLanguage, CompletionItem, CustomCompletionItem, CustomCompletionProvider, Disposable,
  ExtraLib, Marker, MonacoApi, NormalizedExtraLib, Position, Problem, ProblemSeverity, TextModel,
} from "./core-types.ts";

const configuredMonaco = new WeakSet<MonacoApi>();
const snippetStates = new WeakMap<MonacoApi, { count: number; disposables: Disposable[] }>();

const DEFAULT_SNIPPETS = [
  {
    label: t("snippets.logLabel"),
    filterText: "log",
    detail: t("snippets.logLabel"),
    documentation: t("snippets.logDoc"),
    insertText: "console.log(${1:值});",
    sortText: "0-log"
  },
  {
    label: t("snippets.fnLabel"),
    filterText: "fn",
    detail: t("snippets.fnDetail"),
    documentation: t("snippets.fnDoc"),
    insertText: "function ${1:函数名}(${2:参数}) {\\n\\t${0}\\n}",
    sortText: "0-fn"
  },
  {
    label: t("snippets.forOfLabel"),
    filterText: "forof",
    detail: t("snippets.forOfDetail"),
    documentation: t("snippets.forOfDoc"),
    insertText: "for (const ${1:项} of ${2:列表}) {\\n\\t${0}\\n}",
    sortText: "0-forof"
  },
  {
    label: t("snippets.ifLabel"),
    filterText: "if",
    detail: t("snippets.ifDetail"),
    documentation: t("snippets.ifDoc"),
    insertText: "if (${1:条件}) {\\n\\t${0}\\n}",
    sortText: "0-if"
  },
  {
    label: t("snippets.tryCatchLabel"),
    filterText: "trycatch",
    detail: t("snippets.tryCatchDetail"),
    documentation: t("snippets.tryCatchDoc"),
    insertText: "try {\\n\\t${1}\\n} catch (${2:错误}) {\\n\\tconsole.error(${2:错误});\\n}",
    sortText: "0-trycatch"
  }
];

function normalizeLanguage(language?: string): CodeLanguage {
  return language === "typescript" ? "typescript" : "javascript";
}

function configureGlobalDefaults(monaco: MonacoApi): void {
  if (configuredMonaco.has(monaco)) {
    return;
  }

  const tsDefaults = monaco.languages.typescript.typescriptDefaults;
  const jsDefaults = monaco.languages.typescript.javascriptDefaults;

  const sharedCompiler = {
    target: monaco.languages.typescript.ScriptTarget.ES2020,
    module: monaco.languages.typescript.ModuleKind.ESNext,
    moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
    allowNonTsExtensions: true,
    allowSyntheticDefaultImports: true,
    esModuleInterop: true,
    strict: true,
    noEmit: true,
    lib: ["es2020", "dom"]
  };

  tsDefaults.setEagerModelSync(true);
  jsDefaults.setEagerModelSync(true);

  tsDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
    noSuggestionDiagnostics: false
  });

  jsDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
    noSuggestionDiagnostics: false
  });

  tsDefaults.setCompilerOptions(sharedCompiler);
  jsDefaults.setCompilerOptions({
    ...sharedCompiler,
    allowJs: true,
    checkJs: true
  });

  configuredMonaco.add(monaco);
}

function severityFromMarker(monaco: MonacoApi, severity: number): ProblemSeverity {
  if (severity === monaco.MarkerSeverity.Error) {
    return "error";
  }
  if (severity === monaco.MarkerSeverity.Warning) {
    return "warning";
  }
  if (severity === monaco.MarkerSeverity.Info) {
    return "info";
  }
  return "hint";
}

function markerToProblem(monaco: MonacoApi, marker: Marker): Problem {
  const code = typeof marker.code === "object" ? marker.code.value : marker.code;
  const severity = severityFromMarker(monaco, marker.severity);

  return {
    source: t("diagnostics.sourceDiagnostic"),
    severity,
    message: marker.message,
    line: marker.startLineNumber || 0,
    column: marker.startColumn || 0,
    endLine: marker.endLineNumber || 0,
    endColumn: marker.endColumn || 0,
    code: code || "",
    explain: `${t("diagnostics.levelLabel")}：${severity === "error" ? t("common.error") : severity === "warning" ? t("common.warning") : severity === "info" ? t("common.info") : t("common.hint")}`
  };
}

function acquireSnippetProviders(monaco: MonacoApi): void {
  let state = snippetStates.get(monaco);
  if (!state) {
    const register = (language: CodeLanguage) =>
      monaco.languages.registerCompletionItemProvider(language, {
        provideCompletionItems(model, position) {
          const word = model.getWordUntilPosition(position);
          const range = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: word.endColumn
          };

          const suggestions = DEFAULT_SNIPPETS.map((snippet) => ({
            label: snippet.label,
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: snippet.detail,
            documentation: snippet.documentation,
            insertText: snippet.insertText,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            filterText: snippet.filterText,
            range,
            sortText: snippet.sortText
          }));

          return { suggestions };
        }
      });

    const javascript = register("javascript");
    try {
      state = { count: 0, disposables: [javascript, register("typescript")] };
    } catch (error) {
      javascript.dispose();
      throw error;
    }
    snippetStates.set(monaco, state);
  }

  state.count += 1;
}

function releaseSnippetProviders(monaco: MonacoApi): void {
  const state = snippetStates.get(monaco);
  if (!state) return;
  state.count -= 1;
  if (state.count === 0) {
    state.disposables.forEach((item) => item.dispose());
    snippetStates.delete(monaco);
  }
}

function completionKindFromName(monaco: MonacoApi, value: number | string | undefined): number {
  if (typeof value === "number") {
    return value;
  }

  const kindName = String(value || "text").toLowerCase();
  const table: Record<string, number> = {
    text: monaco.languages.CompletionItemKind.Text,
    method: monaco.languages.CompletionItemKind.Method,
    function: monaco.languages.CompletionItemKind.Function,
    constructor: monaco.languages.CompletionItemKind.Constructor,
    field: monaco.languages.CompletionItemKind.Field,
    variable: monaco.languages.CompletionItemKind.Variable,
    class: monaco.languages.CompletionItemKind.Class,
    interface: monaco.languages.CompletionItemKind.Interface,
    module: monaco.languages.CompletionItemKind.Module,
    property: monaco.languages.CompletionItemKind.Property,
    unit: monaco.languages.CompletionItemKind.Unit,
    value: monaco.languages.CompletionItemKind.Value,
    enum: monaco.languages.CompletionItemKind.Enum,
    keyword: monaco.languages.CompletionItemKind.Keyword,
    snippet: monaco.languages.CompletionItemKind.Snippet,
    color: monaco.languages.CompletionItemKind.Color,
    file: monaco.languages.CompletionItemKind.File,
    reference: monaco.languages.CompletionItemKind.Reference,
    folder: monaco.languages.CompletionItemKind.Folder,
    enummember: monaco.languages.CompletionItemKind.EnumMember,
    constant: monaco.languages.CompletionItemKind.Constant,
    struct: monaco.languages.CompletionItemKind.Struct,
    event: monaco.languages.CompletionItemKind.Event,
    operator: monaco.languages.CompletionItemKind.Operator,
    typeparameter: monaco.languages.CompletionItemKind.TypeParameter
  };

  return table[kindName] ?? monaco.languages.CompletionItemKind.Text;
}

function toMonacoSuggestion(monaco: MonacoApi, model: TextModel, position: Position, item: CustomCompletionItem): CompletionItem {
  const word = model.getWordUntilPosition(position);
  const defaultRange = {
    startLineNumber: position.lineNumber,
    endLineNumber: position.lineNumber,
    startColumn: word.startColumn,
    endColumn: word.endColumn
  };

  const suggestion: CompletionItem = {
    label: item.label,
    kind: completionKindFromName(monaco, item.kind),
    detail: item.detail,
    documentation: item.documentation,
    insertText: item.insertText != null ? item.insertText : item.label,
    sortText: item.sortText,
    filterText: item.filterText,
    range: item.range || defaultRange
  };

  if (item.snippet) {
    suggestion.insertTextRules = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
  }

  if (item.command) {
    suggestion.command = item.command;
  }

  return suggestion;
}

function createCustomCompletionBridge(monaco: MonacoApi, model: TextModel, language: CodeLanguage) {
  const providers: CustomCompletionProvider[] = [];
  let disposed = false;

  const disposable = monaco.languages.registerCompletionItemProvider(language, {
    triggerCharacters: [".", "\"", "'", "/", "@", "<", ":"],
    async provideCompletionItems(activeModel, position, context, token) {
      if (disposed || token.isCancellationRequested || activeModel.isDisposed() || activeModel.uri.toString() !== model.uri.toString()) {
        return { suggestions: [] };
      }

      const suggestions: CompletionItem[] = [];

      for (const provider of [...providers]) {
        if (disposed || token.isCancellationRequested || activeModel.isDisposed()) return { suggestions: [] };
        if (!providers.includes(provider)) continue;
        try {
          const result = await provider.provideCompletionItems({
            monaco,
            model: activeModel,
            position,
            context,
            token,
            language
          });

          if (disposed || token.isCancellationRequested || activeModel.isDisposed()) return { suggestions: [] };
          if (!providers.includes(provider)) continue;
          const items = Array.isArray(result) ? result : result && Array.isArray(result.suggestions) ? result.suggestions : [];

          items.forEach((item) => {
            if (!item || !item.label) {
              return;
            }
            suggestions.push(toMonacoSuggestion(monaco, activeModel, position, item));
          });
        } catch (error) {
          console.error("CodeTip: 自定义补全提供器执行失败", error);
        }
      }

      return { suggestions };
    }
  });

  return {
    register(provider: CustomCompletionProvider): Disposable {
      if (disposed) throw new Error("CodeTip: language service has been disposed.");
      providers.push(provider);
      return {
        dispose() {
          const index = providers.indexOf(provider);
          if (index >= 0) {
            providers.splice(index, 1);
          }
        }
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      providers.length = 0;
      disposable.dispose();
    }
  };
}

function normalizeLibEntries(libs: ExtraLib | ExtraLib[] | null | undefined): NormalizedExtraLib[] {
  return toArray(libs)
    .filter((item) => item && typeof item.content === "string")
    .map((item, index) => ({
      id: String(item.id || item.filePath || item.name || `lib-${index + 1}`),
      name: item.name || `extra-${index + 1}.d.ts`,
      content: item.content,
      enabled: item.enabled !== false,
      filePath: item.filePath || ""
    }));
}

interface ActiveLib extends Disposable { key: string; signature: string }
function libIdentity(entry: NormalizedExtraLib, scope: string, index: number) {
  const safeName = sanitizeFileName(entry.name, `extra-${index + 1}.d.ts`);
  const filePath = entry.filePath || `file:///code-tip/${scope}/${safeName}`;
  return { filePath, signature: `${filePath}\n${entry.content}` };
}
function toDisposable(monaco: MonacoApi, entry: NormalizedExtraLib, scope: string, index: number): ActiveLib {
  const { filePath, signature } = libIdentity(entry, scope, index);
  const tsDisposable = monaco.languages.typescript.typescriptDefaults.addExtraLib(entry.content, filePath);
  let jsDisposable: Disposable;
  try {
    jsDisposable = monaco.languages.typescript.javascriptDefaults.addExtraLib(entry.content, filePath);
  } catch (error) {
    tsDisposable.dispose();
    throw error;
  }

  return {
    key: entry.id,
    signature,
    dispose() {
      tsDisposable.dispose();
      jsDisposable.dispose();
    }
  };
}

export { normalizeLanguage };

export interface LanguageServiceOptions {
  monaco: MonacoApi;
  model: TextModel;
  language?: string;
  libs?: ExtraLib | ExtraLib[] | null;
}
export interface LanguageService extends Disposable {
  language: CodeLanguage;
  addExtraLib(lib: ExtraLib, scope?: string): Disposable;
  getExtraLibs(scope: string): NormalizedExtraLib[];
  setExtraLibs(scope: string, libs: ExtraLib | ExtraLib[] | null | undefined): void;
  observeDiagnostics(onChange: (problems: Problem[]) => void): Disposable;
  registerCompletionProvider(provider: CustomCompletionProvider): Disposable;
}
interface LibScope { declared: NormalizedExtraLib[]; active: Map<string, ActiveLib> }

export function createLanguageService(options: LanguageServiceOptions): LanguageService {
  const monaco = options.monaco;
  const language = normalizeLanguage(options.language);
  const model = options.model;

  configureGlobalDefaults(monaco);
  acquireSnippetProviders(monaco);

  let completionBridge: ReturnType<typeof createCustomCompletionBridge>;
  try {
    completionBridge = createCustomCompletionBridge(monaco, model, language);
  } catch (error) {
    releaseSnippetProviders(monaco);
    throw error;
  }
  const scopes = new Map<string, LibScope>();
  const observers = new Set<Disposable>();
  let disposed = false;

  function ensureScope(scope: string): LibScope {
    if (disposed) throw new Error("CodeTip: language service has been disposed.");
    let state = scopes.get(scope);
    if (!state) {
      state = {
        declared: [],
        active: new Map()
      };
      scopes.set(scope, state);
    }
    return state;
  }

  function getExtraLibs(scope: string): NormalizedExtraLib[] {
    const state = ensureScope(scope);
    return state.declared.map((item) => ({ ...item }));
  }

  function setExtraLibs(scope: string, libs: ExtraLib | ExtraLib[] | null | undefined): void {
    const state = ensureScope(scope);
    const declared = normalizeLibEntries(libs);

    const nextActive = new Map<string, ActiveLib>();
    const usedKeys = new Set<string>();

    try {
      declared.forEach((entry, index) => {
        const baseKey = entry.id || `lib-${index + 1}`;
        let key = baseKey;
        let attempt = 1;
        while (usedKeys.has(key)) {
          attempt += 1;
          key = `${baseKey}-${attempt}`;
        }
        usedKeys.add(key);

        if (!entry.enabled || typeof entry.content !== "string") {
          return;
        }

        const existing = state.active.get(key);
        const identity = libIdentity(entry, scope, index);
        if (existing && existing.signature === identity.signature) {
          nextActive.set(key, existing);
        } else {
          if (existing) {
            existing.dispose();
          }
          const next = toDisposable(monaco, { ...entry, id: key }, scope, index);
          nextActive.set(key, next);
        }
      });
    } catch (error) {
      // A partial Monaco registration must not leave unowned extra libraries.
      const active = new Set([...state.active.values(), ...nextActive.values()]);
      active.forEach((item) => item.dispose());
      state.active.clear();
      state.declared = [];
      throw error;
    }

    state.active.forEach((item, key) => {
      if (!nextActive.has(key)) {
        item.dispose();
      }
    });

    state.active = nextActive;
    state.declared = declared;
  }

  function addExtraLib(lib: ExtraLib, scope = "manual"): Disposable {
    const list = getExtraLibs(scope);
    const id = lib && lib.id ? lib.id : createId("extra-lib");
    setExtraLibs(scope, [...list, { ...lib, id }]);

    let removed = false;
    return {
      dispose() {
        if (removed || disposed) return;
        removed = true;
        const nextList = getExtraLibs(scope).filter((item) => item.id !== id);
        setExtraLibs(scope, nextList);
      }
    };
  }

  try {
    toArray(options.libs).forEach((lib) => {
      addExtraLib(lib, "init");
    });
  } catch (error) {
    dispose();
    throw error;
  }

  function observeDiagnostics(onChange: (problems: Problem[]) => void): Disposable {
    if (disposed) throw new Error("CodeTip: language service has been disposed.");
    const emit = () => {
      if (disposed || model.isDisposed()) return;
      const markers = monaco.editor.getModelMarkers({ resource: model.uri });
      onChange(markers.map((marker) => markerToProblem(monaco, marker)));
    };

    const markerDisposable = monaco.editor.onDidChangeMarkers((resources) => {
      for (const resource of resources) {
        if (resource.toString() === model.uri.toString()) {
          emit();
          break;
        }
      }
    });

    const observer: Disposable = {
      dispose() {
        markerDisposable.dispose();
        observers.delete(observer);
      }
    };
    observers.add(observer);
    try {
      emit();
    } catch (error) {
      observer.dispose();
      throw error;
    }
    return observer;
  }

  function registerCompletionProvider(provider: CustomCompletionProvider): Disposable {
    if (!provider || typeof provider.provideCompletionItems !== "function") {
      throw new Error("CodeTip: 补全提供器必须实现 provideCompletionItems(context)。");
    }

    return completionBridge.register(provider);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    observers.forEach((observer) => observer.dispose());
    observers.clear();
    completionBridge.dispose();
    scopes.forEach((state) => {
      state.active.forEach((item) => item.dispose());
      state.active.clear();
      state.declared = [];
    });
    scopes.clear();
    releaseSnippetProviders(monaco);
  }

  return {
    language,
    addExtraLib,
    getExtraLibs,
    setExtraLibs,
    observeDiagnostics,
    registerCompletionProvider,
    dispose
  };
}
