import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { consoleText, locationText, localizedSeverity, sortProblems } from '../src/modules/code-tip/presentation.ts';

test('problem presentation preserves severity/location ordering without mutating diagnostics', () => {
  const problems = [
    { severity: 'hint', line: 1 }, { severity: 'error', line: 4, column: 2 },
    { severity: 'error', line: 4, column: 1 }, { severity: 'warning', line: 2 }
  ];
  const sorted = sortProblems(problems);
  assert.equal(sorted[0], problems[2]);
  assert.equal(sorted[1], problems[1]);
  assert.equal(problems[0].severity, 'hint');
  assert.equal(locationText({}), 'L?');
  assert.equal(locationText({ line: 4 }), 'L4:C1');
  assert.equal(localizedSeverity('warn'), localizedSeverity('warning'));
  assert.equal(consoleText(['value', 42, null]), 'value 42 ');
});

async function harness({ loader = Promise.resolve({}), builtin = false, builtinResponse, compile, previewRun } = {}) {
  const mounted = [], unmount = [], effects = [], extraLibraries = [];
  let diagnosticListener, messageListener, callbacks;
  let sourceValue = 'const value = 1;';
  const model = {};
  const editor = { getValue: () => sourceValue, setValue: value => { sourceValue = value; } };
  const languageService = {
    setExtraLibs: (group, values) => extraLibraries.push([group, values]),
    observeDiagnostics(callback) { diagnosticListener = callback; return { dispose: () => effects.push('diagnostics:dispose') }; },
    registerCompletionProvider: provider => ({ dispose() {} }),
    dispose: () => effects.push('service:dispose')
  };
  const context = {
    onMounted: fn => mounted.push(fn),
    onBeforeUnmount: fn => unmount.push(fn),
    reactive: value => value,
    ref: value => ({ value }),
    shallowRef: value => ({ value }),
    loadMonaco: () => loader,
    normalizeLanguage: value => value === 'javascript' ? 'javascript' : 'typescript',
    createEditorCore(options) {
      callbacks = options;
      effects.push('core:create');
      return { editor, model, dispose: () => effects.push('core:dispose') };
    },
    createLanguageService: () => languageService,
    createCompiler: () => ({
      compile: compile || (async () => ({ code: 'console.log(1)', errors: [], warnings: [] })),
      dispose: () => effects.push('compiler:dispose')
    }),
    createPreviewSandbox(options) {
      messageListener = options.onMessage;
      return {
        run: previewRun || (async code => { effects.push(`run:${code}`); }),
        dispose: () => effects.push('preview:dispose')
      };
    },
    createId: prefix => `${prefix}-unique`,
    debounce(fn) { const callback = () => fn(); callback.cancel = () => effects.push('debounce:cancel'); return callback; },
    t: key => key,
    format: (template, values) => `${template}:${JSON.stringify(values)}`,
    consoleText,
    console,
    fetch: async () => builtinResponse || { ok: true, text: async () => 'declare const builtin: string;' }
  };
  const source = stripTypeScriptTypes(await readFile(new URL('../src/modules/code-tip/useCodeTip.ts', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?$/gm, '')
    .replaceAll('export function ', 'function ')
    .replaceAll('import.meta.env.BASE_URL', '"/"');
  runInNewContext(`${source}\nglobalThis.useEditor = useCodeTip;`, context);
  const view = context.useEditor({
    editorHost: () => ({}), previewHost: () => ({}), language: 'typescript',
    loadBuiltinLib: builtin, autoRunOnInit: false
  });
  return {
    view, effects, extraLibraries, callbacks: () => callbacks,
    mount: () => mounted.forEach(fn => fn()),
    unmount: () => unmount.forEach(fn => fn()),
    diagnostic: value => diagnosticListener(value),
    message: value => messageListener(value)
  };
}

test('CodeTip queues side-panel state until services exist and exposes the existing editor API', async () => {
  const h = await harness();
  h.view.setTypeLibraries([{ id: 'custom', name: 'custom.d.ts', content: 'declare const custom: number;' }]);
  h.view.setMappingDts('type Vec3 = {x:number};');
  h.mount();
  await h.view.ready;
  assert.ok(h.extraLibraries.some(([group, values]) => group === 'type-library' && values[0]?.id === 'custom'));
  assert.ok(h.extraLibraries.some(([group, values]) => group === 'type-mapping' && values[0]?.id === 'mapping-dts'));
  h.view.api.value.setValue('updated');
  assert.equal(h.view.api.value.getValue(), 'updated');
  const manual = h.view.api.value.addLib({ content: 'declare const added: number;', name: 'added.d.ts' });
  manual.dispose();
  assert.equal(h.extraLibraries.at(-1)[0], 'manual');
  assert.equal(h.extraLibraries.at(-1)[1].length, 0);
  h.unmount();
  assert.equal(h.view.api.value, null);
  assert.equal(h.view.active.value, false);
  for (const name of ['core', 'service', 'compiler', 'preview', 'diagnostics']) {
    assert.equal(h.effects.filter(effect => effect === `${name}:dispose`).length, 1);
  }
});

test('unmount during Monaco loading settles readiness without constructing late resources', async () => {
  const loader = Promise.withResolvers();
  const h = await harness({ loader: loader.promise });
  h.mount();
  h.unmount();
  await h.view.ready;
  loader.resolve({});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.effects.includes('core:create'), false);
});

test('initialization failure rejects readiness and cleans up partial resources', async () => {
  const loader = Promise.withResolvers();
  const h = await harness({ loader: loader.promise });
  h.mount();
  loader.reject(new Error('Monaco unavailable'));
  await assert.rejects(h.view.ready, /Monaco unavailable/);
  assert.equal(h.view.active.value, false);
});

test('compile responses cannot overwrite a newer run or update an unmounted editor', async () => {
  const pending = [];
  const h = await harness({ compile: () => {
    const deferred = Promise.withResolvers();
    pending.push(deferred);
    return deferred.promise;
  } });
  h.mount();
  await h.view.ready;
  const first = h.view.run(), second = h.view.run();
  pending[1].resolve({ code: 'new', errors: [], warnings: [] });
  await second;
  pending[0].resolve({ code: 'old', errors: [], warnings: [] });
  await first;
  assert.ok(h.effects.includes('run:new'));
  assert.equal(h.effects.includes('run:old'), false);
  const last = h.view.run();
  h.unmount();
  pending[2].resolve({ code: 'unmounted', errors: [], warnings: [] });
  await last;
  assert.equal(h.effects.includes('run:unmounted'), false);
});

test('problem clearing retains language diagnostics while console and runtime errors update Vue state', async () => {
  const h = await harness();
  h.mount();
  await h.view.ready;
  h.diagnostic([{ severity: 'warning', message: 'diagnostic' }]);
  h.message({ type: 'runtime-error', payload: { message: 'failed', lineno: 4, colno: 2, stack: 'trace' } });
  assert.equal(h.view.problems.value.length, 2);
  assert.equal(h.view.runtimeStatus.tone, 'error');
  h.view.clearProblems();
  assert.equal(h.view.problems.value.length, 1);
  assert.equal(h.view.problems.value[0].message, 'diagnostic');
  h.message({ type: 'console', payload: { level: 'info', args: ['output', 42] } });
  assert.equal(h.view.consoleRows.value[0].text, 'output 42');
  h.view.clearConsole();
  assert.equal(h.view.consoleRows.value.length, 0);
  h.unmount();
});

test('unmount while the builtin declaration fetch is pending disposes already-created services', async () => {
  const body = Promise.withResolvers();
  const h = await harness({ builtin: true, builtinResponse: { ok: true, text: () => body.promise } });
  h.mount();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(h.effects.includes('core:create'));
  h.unmount();
  body.resolve('declare const late: number;');
  await h.view.ready;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.view.api.value, null);
  assert.ok(h.effects.includes('core:dispose'));
  assert.equal(h.effects.includes('preview:dispose'), false, 'a late fetch must not create a sandbox');
});

test('CodeTip owns its UI in typed Vue components and has no retained DOM panel controllers', async () => {
  for (const file of ['codeTip.ts', 'uiPanels.ts', 'code-tip.entry.ts', 'typeLibraryPanel.ts', 'typeMappingPanel.ts']) {
    await assert.rejects(access(new URL(`../src/modules/code-tip/${file}`, import.meta.url)), { code: 'ENOENT' });
  }
  for (const file of ['EditorPanel', 'PreviewPanel', 'TypeLibraryPanel', 'TypeMappingPanel']) {
    const source = await readFile(new URL(`../src/components/code-tip/${file}.vue`, import.meta.url), 'utf8');
    assert.match(source, /<script setup lang="ts">/);
    assert.doesNotMatch(source, /v-html|\.innerHTML\s*=/);
  }
});
