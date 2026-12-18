import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { createContext, runInContext } from 'node:vm';
import test from 'node:test';

function load(name, exports, globals = {}) {
  let source = stripTypeScriptTypes(readFileSync(new URL(`../src/modules/code-tip/${name}.ts`, import.meta.url), 'utf8'));
  source = source.replace(/^import .*?;\s*$/gm, '').replace(/^export \{.*?\};\s*$/gm, '').replace(/\bexport (?=(?:async )?function|const|let|class)/g, '');
  source = source.replaceAll('import.meta.url', '"https://app.example/core.ts"');
  const context = createContext({
    console, URL, setTimeout, clearTimeout, compilerAsset: '/typescript.js', sandboxSource: '',
    createId: (() => { let n = 0; return prefix => `${prefix}-${++n}`; })(),
    normalizeLanguage: language => language === 'typescript' ? 'typescript' : 'javascript',
    isRecord: value => typeof value === 'object' && value !== null,
    toArray: value => value == null ? [] : Array.isArray(value) ? value : [value],
    sanitizeFileName: name => name,
    t: key => key,
    ...globals,
  });
  return runInContext(`${source}\n({${exports.join(',')}})`, context);
}
function makeMonaco() {
  const providers = new Map();
  const markers = new Set();
  const libs = [];
  let registrations = 0, disposedProviders = 0;
  const defaults = {
    setEagerModelSync() {}, setDiagnosticsOptions() {}, setCompilerOptions() {},
    addExtraLib(content, filePath) {
      const lib = { content, filePath, disposed: false };
      libs.push(lib);
      return { dispose() { lib.disposed = true; } };
    },
  };
  const monaco = {
    languages: {
      CompletionItemKind: { Text: 18, Method: 0, Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider(language, provider) {
        registrations++;
        providers.set(provider, language);
        return { dispose() { if (providers.delete(provider)) disposedProviders++; } };
      },
      typescript: {
        typescriptDefaults: defaults, javascriptDefaults: defaults,
        ScriptTarget: { ES2020: 7 }, ModuleKind: { ESNext: 99 }, ModuleResolutionKind: { NodeJs: 2 },
      },
    },
    MarkerSeverity: { Error: 8, Warning: 4, Info: 2, Hint: 1 },
    editor: {
      getModelMarkers: () => [{ severity: 8, message: 'bad', startLineNumber: 2, startColumn: 3, endLineNumber: 2, endColumn: 5, code: { value: '123' } }],
      onDidChangeMarkers(listener) { markers.add(listener); return { dispose: () => markers.delete(listener) }; },
    },
  };
  const model = {
    uri: { toString: () => 'file:///test.ts' }, isDisposed: () => false,
    getWordUntilPosition: () => ({ word: 'x', startColumn: 1, endColumn: 2 }),
  };
  return { monaco, model, providers, markers, libs, counts: () => ({ registrations, disposedProviders }) };
}

test('language service retains stable libs and owns diagnostics/snippet lifecycle', () => {
  const { createLanguageService } = load('languageJsTs', ['createLanguageService']);
  const fixture = makeMonaco();
  const first = createLanguageService({ ...fixture, language: 'typescript' });
  const second = createLanguageService({ ...fixture, language: 'typescript' });
  assert.equal(fixture.providers.size, 4);
  const lib = { id: 'one', name: 'one.d.ts', content: 'declare const one: number;' };
  first.setExtraLibs('manual', [lib]);
  first.setExtraLibs('manual', [lib]);
  assert.equal(fixture.libs.length, 2, 'no replacement/disposal for unchanged library');
  assert.equal(fixture.libs.some(lib => lib.disposed), false);
  let problems;
  first.observeDiagnostics(value => { problems = value; });
  assert.equal(problems[0].code, '123');
  assert.equal(problems[0].severity, 'error');
  assert.equal(fixture.markers.size, 1);
  first.dispose();
  first.dispose();
  assert.equal(fixture.markers.size, 0);
  assert.equal(fixture.providers.size, 3, 'second service retains shared snippets');
  assert.ok(fixture.libs.every(lib => lib.disposed));
  second.dispose();
  assert.equal(fixture.providers.size, 0);
});

test('completion bridge preserves kind zero and suppresses disposed/cancelled async results', async () => {
  const { createLanguageService } = load('languageJsTs', ['createLanguageService']);
  const fixture = makeMonaco();
  const service = createLanguageService(fixture);
  const bridge = [...fixture.providers.keys()].find(provider => provider.triggerCharacters);
  const token = { isCancellationRequested: false };
  const args = [fixture.model, { lineNumber: 1, column: 2 }, {}, token];
  const registered = service.registerCompletionProvider({
    provideCompletionItems: () => [{ label: 'method', kind: 'method', snippet: true }],
  });
  const result = await bridge.provideCompletionItems(...args);
  assert.equal(result.suggestions[0].kind, 0);
  assert.equal(result.suggestions[0].insertTextRules, 4);
  registered.dispose();
  let finish;
  service.registerCompletionProvider({ provideCompletionItems: () => new Promise(resolve => { finish = resolve; }) });
  const pending = bridge.provideCompletionItems(...args);
  service.dispose();
  finish([{ label: 'late' }]);
  assert.equal((await pending).suggestions.length, 0);
});

test('editor core cancels queued layout and disposes actions, model and fonts once', () => {
  const fontListeners = new Set(), frames = new Map();
  let editorDispose, layouts = 0, modelDisposed = false, actionDisposed = 0;
  const model = { isDisposed: () => modelDisposed, dispose: () => { modelDisposed = true; } };
  const editor = {
    onDidDispose(callback) { editorDispose = callback; return { dispose() {} }; },
    getValue: () => '', layout: () => layouts++, render() {},
    addAction: () => ({ dispose: () => actionDisposed++ }),
    dispose: () => editorDispose(),
  };
  const monaco = {
    Uri: { parse: value => value }, KeyMod: { CtrlCmd: 1 }, KeyCode: { Enter: 2 },
    editor: { createModel: () => model, create: () => editor, remeasureFonts() {} },
  };
  const { createEditorCore } = load('editorCore', ['createEditorCore'], {
    document: { fonts: { addEventListener: (_, fn) => fontListeners.add(fn), removeEventListener: (_, fn) => fontListeners.delete(fn) } },
    requestAnimationFrame: fn => { frames.set(1, fn); return 1; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  const core = createEditorCore({ monaco, mount: {}, onRunShortcut() {} });
  assert.equal(frames.size, 1);
  core.dispose();
  core.dispose();
  assert.equal(frames.size, 0);
  assert.equal(fontListeners.size, 0);
  assert.equal(actionDisposed, 1);
  assert.equal(modelDisposed, true);
  assert.equal(layouts, 0);
});

test('compiler validates worker messages, settles failures and refuses work after disposal', async () => {
  let worker;
  class Worker {
    constructor() { worker = this; this.messages = []; }
    postMessage(message) { this.messages.push(message); }
    terminate() { this.terminated = true; }
  }
  const { createCompiler } = load('compiler', ['createCompiler'], {
    Worker, window: { location: { href: 'https://app.example/' } },
  });
  const compiler = createCompiler();
  const result = compiler.compile({ code: '1' });
  const id = worker.messages[0].id;
  worker.onmessage({ data: { id, type: 'unknown' } });
  worker.onmessage({ data: { id, type: 'compile:result', result: { code: '1', errors: [], warnings: [], sourcemap: '' } } });
  assert.equal((await result).code, '1');
  const bad = compiler.compile({});
  worker.onmessage({ data: { id: worker.messages[1].id, type: 'compile:result', result: null } });
  await assert.rejects(bad, /invalid compiler result/);
  const pending = compiler.compile({});
  compiler.dispose();
  await assert.rejects(pending, /Compiler disposed/);
  assert.equal(worker.onmessage, null);
  assert.equal(worker.terminated, true);
  await assert.rejects(compiler.compile({}), /disposed/);
});

test('preview validates sender/payload and rejects a run waiting at disposal', async () => {
  const listeners = new Set(), posted = [];
  const iframe = {
    setAttribute() {}, remove() {}, contentWindow: { postMessage: value => posted.push(value) },
  };
  const { createPreviewSandbox } = load('preview', ['createPreviewSandbox'], {
    resolveElement: value => value,
    document: { createElement: () => iframe },
    window: { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) },
  });
  const messages = [];
  const sandbox = createPreviewSandbox({ mount: { replaceChildren() {}, appendChild() {} }, onMessage: value => messages.push(value) });
  const listener = [...listeners][0];
  listener({ source: {}, data: { channel: sandbox.channel, type: 'sandbox-ready', payload: {} } });
  listener({ source: iframe.contentWindow, data: { channel: sandbox.channel, type: 'console', payload: { level: 'log', args: [7] } } });
  assert.equal(messages.length, 0);
  const pending = sandbox.run('42');
  sandbox.dispose();
  await assert.rejects(pending, /disposed/);
  assert.equal(posted.length, 0);
  assert.equal(listeners.size, 0);
  await assert.rejects(sandbox.run('1'), /disposed/);
});

test('Monaco loader shares concurrent loads and retries a failed AMD request', async () => {
  const scripts = [], callbacks = [];
  const window = {};
  const { loadMonaco } = load('monacoLoader', ['loadMonaco'], {
    window,
    document: {
      createElement: () => ({ remove() {} }),
      head: { appendChild: script => scripts.push(script) },
    },
  });
  const first = loadMonaco();
  assert.equal(first, loadMonaco());
  scripts[0].onerror();
  await assert.rejects(first, /failed to load/);
  const next = loadMonaco();
  window.require = Object.assign((modules, ready, fail) => callbacks.push({ ready, fail }), { config() {} });
  scripts[1].onload();
  await Promise.resolve();
  await Promise.resolve();
  callbacks[0].fail(new Error('temporary'));
  await assert.rejects(next, /temporary/);
  window.monaco = { editor: {}, languages: { typescript: {} } };
  const retry = loadMonaco();
  await Promise.resolve();
  callbacks[1].ready();
  assert.equal(await retry, window.monaco);
  assert.match(window.MonacoEnvironment.getWorkerUrl(), /^data:text\/javascript/);
});

test('partial extra-lib failure releases both defaults and all service-owned registrations', () => {
  const { createLanguageService } = load('languageJsTs', ['createLanguageService']);
  const fixture = makeMonaco();
  fixture.monaco.languages.typescript.javascriptDefaults = {
    ...fixture.monaco.languages.typescript.javascriptDefaults,
    addExtraLib() { throw new Error('registration failed'); },
  };
  assert.throws(() => createLanguageService({ ...fixture, libs: [{ content: 'declare const x: number;' }] }), /registration failed/);
  assert.ok(fixture.libs.every(lib => lib.disposed));
  assert.equal(fixture.providers.size, 0);
});

test('completion cancellation and provider removal suppress an in-flight response', async () => {
  const { createLanguageService } = load('languageJsTs', ['createLanguageService']);
  for (const mode of ['cancel', 'remove']) {
    const fixture = makeMonaco();
    const service = createLanguageService(fixture);
    const bridge = [...fixture.providers.keys()].find(provider => provider.triggerCharacters);
    let finish;
    const registration = service.registerCompletionProvider({
      provideCompletionItems: () => new Promise(resolve => { finish = resolve; }),
    });
    const token = { isCancellationRequested: false };
    const result = bridge.provideCompletionItems(fixture.model, { lineNumber: 1, column: 1 }, {}, token);
    if (mode === 'cancel') token.isCancellationRequested = true;
    else registration.dispose();
    finish([{ label: 'stale' }]);
    assert.equal((await result).suggestions.length, 0);
    service.dispose();
  }
});

test('worker crashes and postMessage failures reject requests without unresolved work', async () => {
  let worker;
  class Worker {
    constructor() { worker = this; }
    postMessage() { if (this.failPost) throw new Error('clone failed'); }
    terminate() {}
  }
  const { createCompiler } = load('compiler', ['createCompiler'], {
    Worker, window: { location: { href: 'https://app.example/' } },
  });
  const compiler = createCompiler();
  worker.failPost = true;
  await assert.rejects(compiler.compile({}), /clone failed/);
  worker.failPost = false;
  const pending = compiler.compile({});
  worker.onerror({ message: 'crashed' });
  await assert.rejects(pending, /crashed/);
  await assert.rejects(compiler.compile({}), /crashed/);
  compiler.dispose();
});

test('preview readiness posts waiting code only to its sandbox window', async () => {
  let listener;
  const posted = [];
  const iframe = {
    setAttribute() {}, remove() {},
    contentWindow: { postMessage: (message, origin) => posted.push({ message, origin }) },
  };
  const { createPreviewSandbox } = load('preview', ['createPreviewSandbox'], {
    resolveElement: value => value, document: { createElement: () => iframe },
    window: { addEventListener: (_, fn) => { listener = fn; }, removeEventListener() {} },
  });
  const sandbox = createPreviewSandbox({ mount: { replaceChildren() {}, appendChild() {} } });
  const pending = sandbox.run('console.log(42)');
  assert.equal(posted.length, 0);
  listener({ source: iframe.contentWindow, data: { channel: sandbox.channel, type: 'sandbox-ready', payload: {} } });
  await pending;
  assert.equal(posted[0].message.code, 'console.log(42)');
  assert.equal(posted[0].message.channel, sandbox.channel);
  assert.equal(posted[0].origin, '*', 'opaque-origin sandbox requires a wildcard target origin');
  sandbox.dispose();
});
