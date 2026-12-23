import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { compile, createSSRApp } from 'vue';
import { compileTemplate } from 'vue/compiler-sfc';
import { renderToString } from 'vue/server-renderer';
import { editorDocuments } from '../src/modules/editor-host/documents.ts';
import { editorDocumentsPlugin, renderEditorShell } from '../scripts/editor-documents.ts';
import {
  EDITOR_DOCUMENT_COMPONENTS,
  documentDefinition,
  readDocumentTemplate
} from './editor-migration-helpers.mjs';

const read = relative => readFile(new URL(relative, import.meta.url), 'utf8');

test('the manifest exposes all canonical editor URLs and domain Vue templates', async () => {
  assert.deepEqual(
    Object.values(editorDocuments).map(definition => definition.path).sort(),
    Object.keys(EDITOR_DOCUMENT_COMPONENTS).map(page => `editors/${page}`).sort()
  );
  for (const [page, component] of Object.entries(EDITOR_DOCUMENT_COMPONENTS)) {
    const definition = documentDefinition(page);
    assert.equal(`${definition.component}.vue`, component);
    const template = await readDocumentTemplate(page);
    const { errors } = compileTemplate({ source: template, filename: component, id: definition.component });
    assert.deepEqual(errors, [], `${component} must compile as a Vue template`);
    if (definition.entry) {
      assert.match(definition.entry, /^(?:pointsbuilder\/editor|composition\/editor|generator\/editor|bezier|code-tip)\/[\w-]+\.entry$/);
      await access(new URL(`../src/modules/${definition.entry}.ts`, import.meta.url));
    }
    for (const asset of [...definition.styles, ...(definition.scripts || [])]) {
      if (!/^https?:/.test(asset)) await access(new URL(`../public/${asset}`, import.meta.url));
    }
  }
});

test('generated shells preserve asset order, body contracts and root or nested base paths', () => {
  for (const base of ['/', '/CooParticlesAPITools/']) {
    for (const [key, definition] of Object.entries(editorDocuments)) {
      const shell = renderEditorShell(key, base);
      assert.ok(shell.includes(`<link rel="icon" type="image/svg+xml" href="${base}coo-particles.svg">`));
      const styles = [...shell.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(match => match[1]);
      assert.deepEqual(styles, definition.styles.map(asset => `${base}${asset}`));
      const scripts = [...shell.matchAll(/<script src="([^"]+)"><\/script>/g)].map(match => match[1]);
      assert.deepEqual(scripts, (definition.scripts || []).map(asset => /^https?:/.test(asset) ? asset : `${base}${asset}`));
      for (const [name, value] of Object.entries(definition.body)) {
        assert.ok(shell.includes(`${name}="${value}"`), `${key} is missing ${name}`);
      }
      assert.ok(shell.includes(`data-editor-document="${key}"`));
      assert.ok(shell.includes(`<script type="module" src="${base}src/modules/editor-host/bootstrap.ts"></script>`));
      assert.equal((shell.match(/type="module"/g) || []).length, 1);
      assert.doesNotMatch(shell, /importmap|assets\/src\/js\/pages\/.*\.js/);
    }
  }
});

test('Vite generates canonical editor shells without legacy output', async (t) => {
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), 'coo-editor-shell-test-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(temporaryRoot)), path.resolve(tmpdir()));
    assert.ok(path.basename(temporaryRoot).startsWith('coo-editor-shell-test-'));
    await rm(temporaryRoot, { recursive: true, force: true });
  });
  const redirectSource = stripTypeScriptTypes(await read('../src/modules/editor-host/redirect.ts'));
  for (const base of ['/', '/tools/']) {
    const plugin = editorDocumentsPlugin();
    const config = await plugin.config({ root: temporaryRoot, base });
    const inputs = config.build.rollupOptions.input;
    for (const [key, definition] of Object.entries(editorDocuments)) {
      assert.equal(inputs[key], path.join(temporaryRoot, definition.path));
      const canonical = await readFile(inputs[key], 'utf8');
      assert.equal(canonical, renderEditorShell(key, base));
      assert.equal(inputs[`${key}Compatibility`], undefined);
    }
    assert.equal(inputs.editorIndex, path.join(temporaryRoot, 'editors/index.html'));
    assert.equal(inputs.indexCompatibility, undefined);
    for (const [key, route] of [['editorIndex', 'editors/index.html']]) {
      const index = await readFile(inputs[key], 'utf8');
      assert.ok(index.includes(`src="${base}src/modules/editor-host/redirect.ts"`));
      assert.doesNotMatch(index, /bootstrap\.ts|data-editor-document|rel="stylesheet"/);
      const replacements = [];
      runInNewContext(redirectSource, {
        URL,
        document: { body: { dataset: {} } },
        window: { location: {
          href: `https://editor.example${base}${route}`,
          replace: value => replacements.push(value)
        } }
      });
      assert.deepEqual(replacements, [`https://editor.example${base}workbench`]);
    }
    assert.equal(Object.keys(inputs).length, Object.keys(editorDocuments).length + 2);
  }
});

test('PointsBuilder renders only the navigation belonging to its editor context', async () => {
  const template = await readDocumentTemplate('pointsbuilder.html');
  const render = compile(template);
  for (const [page, managedWorkspace, emitter] of [
    ['pointsbuilder.html', false, false],
    ['pointsbuilder.html', true, false],
    ['pointsbuilder.html', false, true],
    ['pointsbuilder.html', true, true],
    ['composition_pointsbuilder.html', false, false],
    ['composition_pointsbuilder.html', true, false]
  ]) {
    const definition = documentDefinition(page);
    const composition = definition.props?.composition === true;
    const app = createSSRApp({
      props: { composition: Boolean, managedWorkspace: Boolean, emitter: Boolean },
      render
    }, { ...definition.props, managedWorkspace, emitter });
    const html = await renderToString(app);
    for (const id of ['btnReferenceGuidesTab', 'btnRightInstancesTab', 'presetLibraryList', 'paramEditorHost']) {
      assert.ok(html.includes(`id="${id}"`), `${page} is missing ${id}`);
    }
    assert.equal(html.includes('id="btnBackComposition"'), composition);
    assert.equal(html.includes('id="btnPointsBuilderHome"'), !composition && !managedWorkspace && !emitter);
    assert.equal(html.includes('id="btnPointsBuilderEmitterReturn"'), !composition && emitter);
    for (const id of ['btnSaveJson', 'btnLoadJson']) {
      const button = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))?.[0];
      assert.ok(button, `${page} must keep the ${id} event target`);
      assert.equal(button.includes('display:none'), managedWorkspace);
    }
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, `${page} renders duplicate IDs`);
  }
});

async function runBootstrap(key, {
  failRuntime = false,
  missingRuntime = false,
  withoutRuntime = false,
  componentReady,
  runtimeReady,
  iframe = false,
  onRuntime = async () => {},
  existingStyles = ['shell-link', 'shell-style', 'theme-link'],
  componentStyles = ['component-style', 'component-link']
} = {}) {
  const events = [];
  const messages = [];
  const documents = { ...editorDocuments };
  if (withoutRuntime) {
    documents[key] = { ...documents[key] };
    delete documents[key].entry;
  }
  const definition = documents[key];
  const component = { name: definition?.component };
  const styles = existingStyles.map(id => ({ id }));
  const insertedStyles = componentStyles.map(id => ({ id }));
  const styleMoves = [];
  let stylesAtMount;
  const styleSelector = 'style, link[rel="stylesheet"]';
  const document = {
    head: {
      querySelectorAll(selector) {
        assert.equal(selector, styleSelector);
        return [...styles];
      },
      querySelector(selector) {
        assert.equal(selector, styleSelector);
        return styles[0] || null;
      },
      insertBefore(style, reference) {
        assert.ok(styles.includes(reference), 'the reference stylesheet must be in the head');
        assert.ok(styles.includes(style), 'component styles must already be loaded');
        styles.splice(styles.indexOf(style), 1);
        styles.splice(styles.indexOf(reference), 0, style);
        styleMoves.push(style.id);
        return style;
      }
    },
    body: { dataset: { editorDocument: key } },
    documentElement: { dataset: {} }
  };
  const listeners = new Map();
  const window = {
    location: { origin: 'https://editor.example' },
    addEventListener: (name, handler) => listeners.set(name, handler)
  };
  window.parent = iframe ? {
    postMessage(payload, origin) {
      messages.push({
        payload: { ...payload },
        origin,
        ready: document.documentElement.dataset.editorReady,
        events: [...events]
      });
      events.push('ready-message');
    }
  } : window;
  const components = definition ? {
    [`../../pages/${definition.component}.vue`]: async () => {
      events.push('component');
      styles.push(...insertedStyles);
      return { default: component };
    }
  } : {};
  const entries = {
    '../workspace/editor-workspace.ts': async () => events.push('workspace'),
    './navigation.ts': async () => events.push('router')
  };
  if (definition?.entry && !missingRuntime) {
    entries[`../${definition.entry}.ts`] = async () => {
      events.push('runtime');
      await onRuntime({ events, document, messages });
      if (failRuntime) throw new Error('runtime fixture failure');
      return { ready: runtimeReady };
    };
  }
  const context = {
    editorDocuments: documents,
    async hydrateDockingWorkspaces() {},
    installMotion() {
      listeners.set('motion', true);
      return () => listeners.delete('motion');
    },
    installCaretMotion(target) {
      assert.equal(target, document);
      listeners.set('caret', true);
      return () => listeners.delete('caret');
    },
    applyAppTheme(theme) { document.body.dataset.theme = theme; },
    watchAppTheme(handler) {
      listeners.set('theme-change', handler);
      return () => listeners.delete('theme-change');
    },
    document,
    console: { error: (...args) => events.push(['error', ...args]) },
    window,
    glob(pattern) {
      if (pattern === '../../pages/**/*.vue') return components;
      assert.deepEqual([...pattern], [
        '../**/*.entry.ts', '../workspace/editor-workspace.ts', './navigation.ts'
      ]);
      return entries;
    },
    createApp(actualComponent, props) {
      assert.equal(actualComponent, component);
      assert.deepEqual({ ...props }, definition.props || {});
      return {
        mount(target) {
          assert.equal(target, document.body);
          stylesAtMount = styles.map(style => style.id);
          events.push('mount');
          return { ready: componentReady };
        },
        unmount() { events.push('unmount'); }
      };
    }
  };
  const source = stripTypeScriptTypes(await read('../src/modules/editor-host/bootstrap.ts'))
    .replace(/^import .* from ['"][^'"]+['"];?\r?\n/gm, '')
    .replaceAll('import.meta.glob', 'glob')
    .replace('void mountEditorDocument()', 'globalThis.completion = mountEditorDocument()');
  runInNewContext(source, context, { filename: 'editor-bootstrap.ts' });
  await context.completion;
  return { events, messages, listeners, document, styles: styles.map(style => style.id), styleMoves, stylesAtMount };
}

test('componentStylesFirst moves only newly loaded styles before shell styles, in order and before mount', async () => {
  assert.deepEqual(
    Object.entries(editorDocuments).filter(([, definition]) => definition.componentStylesFirst).map(([key]) => key).sort(),
    ['bezier', 'compositionBezier']
  );
  const existingStyles = ['shell-link', 'shell-style', 'theme-link'];
  const componentStyles = ['component-style', 'component-link'];
  for (const [key, definition] of Object.entries(editorDocuments)) {
    const result = await runBootstrap(key, { existingStyles, componentStyles });
    const expected = definition.componentStylesFirst
      ? [...componentStyles, ...existingStyles]
      : [...existingStyles, ...componentStyles];
    assert.equal(result.document.documentElement.dataset.editorReady, 'true', key);
    assert.deepEqual(result.styles, expected, `${key}: final cascade order`);
    assert.deepEqual(result.stylesAtMount, expected, `${key}: cascade order before Vue mount`);
    assert.deepEqual(result.styleMoves, definition.componentStylesFirst ? componentStyles : [], key);
  }
  for (const options of [
    { existingStyles: [], componentStyles },
    { existingStyles, componentStyles: [] }
  ]) {
    const result = await runBootstrap('bezier', options);
    assert.equal(result.document.documentElement.dataset.editorReady, 'true');
    assert.deepEqual(result.messages, [], 'standalone documents do not notify themselves');
    assert.deepEqual(result.stylesAtMount, [...options.existingStyles, ...options.componentStyles]);
    assert.deepEqual(result.styleMoves, [], 'nothing should move without both existing and new styles');
  }
});

test('bootstrap mounts each document before compatibility controllers and runtime initialization', async () => {
  for (const [key, definition] of Object.entries(editorDocuments)) {
    const result = await runBootstrap(key);
    assert.deepEqual(result.events, [
      'component', 'mount',
      ...(definition.router ? ['router'] : []),
      ...(definition.entry ? ['runtime'] : []),
      ...(definition.workspace ? ['workspace'] : [])
    ], key);
    assert.equal(result.document.documentElement.dataset.editorReady, 'true');
    const pagehide = result.listeners.get('pagehide');
    assert.equal(typeof pagehide, 'function');
    const themeWatch = result.listeners.get('theme-change');
    assert.equal(typeof themeWatch, definition.body['data-theme'] && !definition.entry ? 'function' : 'undefined');
    pagehide({ persisted: true });
    assert.equal(result.events.includes('unmount'), false);
    assert.ok(result.listeners.has('motion') && result.listeners.has('caret'));
    pagehide({ persisted: false });
    assert.equal(result.events.at(-1), 'unmount');
    assert.equal(result.listeners.has('motion'), false);
    assert.equal(result.listeners.has('caret'), false);
    assert.equal(result.listeners.has('theme-change'), false, `${key}: theme listener is released on pagehide`);
  }
});

test('self-contained Vue documents mount and report readiness without a runtime shim', async () => {
  const result = await runBootstrap('compositionBezier', {
    withoutRuntime: true, missingRuntime: true, iframe: true
  });
  assert.deepEqual(result.events, ['component', 'mount', 'ready-message']);
  assert.equal(result.document.documentElement.dataset.editorReady, 'true');
  assert.equal(result.messages.length, 1);
  result.listeners.get('pagehide')({ persisted: false });
  assert.equal(result.events.at(-1), 'unmount');
});

test('CodeTip applies live theme changes to the document root without remounting', async () => {
  assert.ok(editorDocuments.codeTip.styles.some(file => file.endsWith('/glass-theme.css')));
  const { document, events, listeners } = await runBootstrap('codeTip');
  listeners.get('theme-change')('macos-vibrancy-dark');
  assert.equal(document.body.dataset.theme, 'macos-vibrancy-dark');
  assert.deepEqual(events, ['component', 'mount']);
});

test('bootstrap awaits Vue readiness and unmounts when async component initialization fails', async () => {
  const release = Promise.withResolvers();
  let completed = false;
  const pending = runBootstrap('compositionBezier', {
    withoutRuntime: true, iframe: true, componentReady: release.promise
  }).then(result => { completed = true; return result; });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(completed, false);
  release.resolve();
  const result = await pending;
  assert.equal(result.messages.length, 1);
  const failure = Promise.reject(new Error('component failure'));
  void failure.catch(() => {});
  const failed = await runBootstrap('compositionBezier', {
    withoutRuntime: true, iframe: true, componentReady: failure
  });
  assert.equal(failed.document.documentElement.dataset.editorReady, 'error');
  assert.deepEqual(failed.messages, []);
  assert.ok(failed.events.includes('unmount'));
  assert.equal(failed.listeners.has('theme-change'), false);
  assert.equal(failed.listeners.has('motion'), false);
  assert.equal(failed.listeners.has('caret'), false);
});

test('iframe bootstrap posts readiness to the parent origin only after asynchronous runtime initialization', async () => {
  for (const key of Object.keys(editorDocuments)) {
    const result = await runBootstrap(key, { iframe: true });
    assert.equal(result.messages.length, 1, key);
    const [message] = result.messages;
    assert.deepEqual(message.payload, { type: 'coo-editor-ready' });
    assert.equal(message.origin, 'https://editor.example');
    assert.equal(message.ready, 'true');
    assert.ok(message.events.includes('mount'));
    const { entry, workspace } = editorDocuments[key];
    assert.equal(message.events.includes('runtime'), Boolean(entry));
    if (workspace) assert.equal(message.events.at(-1), 'workspace');
    if (entry && !workspace) assert.equal(message.events.at(-1), 'runtime');
    assert.equal(result.events.at(-1), 'ready-message');
  }
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const pending = runBootstrap('composition', {
    iframe: true,
    runtimeReady: release.promise,
    onRuntime(state) {
      entered.resolve(state);
    }
  });
  const state = await entered.promise;
  await new Promise(resolve => setImmediate(resolve));
  try {
    assert.deepEqual(state.messages, [], 'awaiting runtime must not notify the parent');
    assert.equal(state.document.documentElement.dataset.editorReady, undefined);
    assert.equal(state.events.includes('workspace'), false);
  } finally {
    release.resolve();
  }
  const result = await pending;
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].ready, 'true');
});

test('bootstrap reports unknown documents, missing entries and runtime failures as errors', async () => {
  for (const [key, options] of [
    ['unknown', {}],
    ['pointsbuilder', { missingRuntime: true }],
    ['pointsbuilder', { failRuntime: true }]
  ]) {
    const result = await runBootstrap(key, { ...options, iframe: true });
    assert.equal(result.document.documentElement.dataset.editorReady, 'error');
    assert.equal(result.events.at(-1)[0], 'error');
    assert.equal(result.events.includes('mount'), options.failRuntime === true);
    assert.equal(result.listeners.has('pagehide'), false);
    assert.deepEqual(result.messages, [], 'failed initialization must not tell the parent it is ready');
  }
});

test('the frame defers project initialization until its own same-origin document reports readiness', async () => {
  const source = await read('../src/components/EditorPageFrame.vue');
  const functions = ['handleFrameLoad', 'handleLegacyMessage'].map(name => {
    const definition = source.match(new RegExp(`^function ${name}\\([^)]*\\) \\{[\\s\\S]*?^\\}`, 'm'))?.[0];
    assert.ok(definition, `${name} source is required for the frame harness`);
    return definition;
  });
  const effects = [];
  const frameWindow = {};
  const frameDocument = {
    body: { dataset: { editorDocument: 'pointsbuilder' } },
    documentElement: { dataset: {} }
  };
  const context = {
    window: { location: { origin: 'https://editor.example' } },
    route: { query: {} },
    frameRef: { value: { contentDocument: frameDocument, contentWindow: frameWindow } },
    activeProjectId: { value: '' },
    runtimeReady: { value: false },
    savedFileSnapshot: '',
    observedProjectSnapshot: null,
    sendProjectContextToFrame(...args) {
      assert.deepEqual(args, [], 'the DOM load event must not be forwarded as a target window');
      effects.push('context');
    },
    legacyObservedSnapshot() { effects.push('snapshot'); return 'mounted-snapshot'; },
    flushLegacyProjectState() { effects.push('flush'); },
    markLegacyProjectSaved() { effects.push('saved'); }
  };
  runInNewContext(functions.join('\n'), context);
  for (const ready of [undefined, 'false', 'error']) {
    frameDocument.documentElement.dataset.editorReady = ready;
    context.handleFrameLoad({ type: 'load' });
    assert.deepEqual(effects, [], `must wait when editorReady=${ready}`);
    assert.equal(context.observedProjectSnapshot, null);
  }
  frameDocument.documentElement.dataset.editorReady = 'true';
  const event = { origin: 'https://editor.example', source: frameWindow, data: { type: 'coo-editor-ready' } };
  context.handleLegacyMessage({ ...event, source: {} });
  context.handleLegacyMessage({ ...event, origin: 'https://unrelated.example' });
  assert.deepEqual(effects, [], 'unrelated frame and origin messages must be ignored');
  context.handleLegacyMessage(event);
  assert.equal(context.runtimeReady.value, true);
  assert.deepEqual(effects, ['context', 'snapshot', 'flush', 'saved']);
  assert.equal(context.observedProjectSnapshot, 'mounted-snapshot');

  for (const field of ['activeProjectId', 'savedFileSnapshot']) {
    effects.length = 0;
    context.activeProjectId.value = field === 'activeProjectId' ? 'project-id' : '';
    context.savedFileSnapshot = field === 'savedFileSnapshot' ? 'saved-snapshot' : '';
    context.handleLegacyMessage(event);
    assert.deepEqual(effects, ['context', 'snapshot'], `${field} must prevent resetting the saved state`);
  }
  effects.length = 0;
  context.activeProjectId.value = '';
  context.savedFileSnapshot = '';
  delete frameDocument.body.dataset.editorDocument;
  delete frameDocument.documentElement.dataset.editorReady;
  context.handleFrameLoad({ type: 'load' });
  assert.deepEqual(effects, [], 'unmarked or fallback documents cannot enable project saving');
});

test('authored editors live in domain TypeScript modules with no legacy namespace or blog implementation', async () => {
  for (const directory of [
    'src/legacy', 'public/legacy', 'public/editors/assets/blog', 'src/modules/workbench/effects'
  ]) {
    await assert.rejects(access(new URL(`../${directory}`, import.meta.url)), { code: 'ENOENT' }, directory);
  }
  for (const directory of [
    'composition/editor', 'pointsbuilder/editor', 'generator/editor',
    'editor-host', 'code-tip', 'theme/editor', 'preview/editor', 'controls', 'workspace'
  ]) {
    const source = await readdir(new URL(`../src/modules/${directory}`, import.meta.url), { recursive: true });
    assert.ok(source.some(file => file.endsWith('.ts')), `${directory} must contain TypeScript`);
    assert.deepEqual(source.filter(file => /\.(?:js|mjs|cjs)$/.test(file)), [], directory);
  }
  const publicAssets = await readdir(new URL('../public/editors/assets', import.meta.url), { recursive: true });
  assert.deepEqual(
    publicAssets.filter(file => /\.(?:js|mjs|cjs)$/.test(file) && !/(?:^|[/\\])(?:vendor[/\\]|[^/\\]+\.min\.js$)/.test(file)),
    [],
    'authored JavaScript must not remain as a second public implementation'
  );
});
