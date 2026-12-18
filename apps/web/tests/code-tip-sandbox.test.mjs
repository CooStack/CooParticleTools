import assert from 'node:assert/strict';
import test from 'node:test';
import { createContext, runInContext, Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { codeTipSandboxPlugin, compileSandboxSource } from '../scripts/code-tip-sandbox.ts';

const source = await compileSandboxSource();

function runtime(code = source) {
  const messages = [], listeners = new Map();
  const channel = 'sandbox-test';
  const parent = { postMessage: message => messages.push(message) };
  let context;
  const document = {
    currentScript: { getAttribute: name => name === 'data-channel' ? channel : null },
    createElement: () => ({ text: '', remove() {} }),
    body: {
      appendChild(script) {
        try { runInContext(script.text, context); }
        catch (error) {
          for (const callback of listeners.get('error') || []) callback({ error, message: error.message });
        }
      },
    },
  };
  context = createContext({
    document, parent, setTimeout, clearTimeout,
    console: { log() {}, info() {}, warn() {}, error() {} },
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
  });
  context.window = context;
  runInContext(code, context);
  return {
    context, messages, listeners,
    run: async (code, overrides = {}) => {
      for (const callback of listeners.get('message') || []) {
        await callback({ source: parent, data: { channel, type: 'code-tip:run', code }, ...overrides });
      }
    },
  };
}

test('typed sandbox compiles to standalone classic JavaScript and preserves execution/console contracts', async () => {
  new Script(source);
  assert.doesNotMatch(source, /^\s*(?:import|export)\s/m);
  const sandbox = runtime();
  assert.equal(sandbox.messages[0].type, 'sandbox-ready');
  await sandbox.run('console.log("ok", toolkit.sum(2, 3), await magicBolt("abc", { retries: 2, timeoutMs: 0 }));');
  assert.equal(sandbox.messages.at(-1).type, 'run-success');
  const log = sandbox.messages.find(message => message.type === 'console');
  assert.deepEqual(Array.from(log.payload.args), ['ok', '5', '5']);
  assert.equal(sandbox.listeners.get('error').size, 1, 'per-run parse-error listener is released');
  assert.equal(Object.keys(sandbox.context).filter(key => key.startsWith('__ct_run_')).length, 0);
});

test('sandbox rejects spoofed senders and keeps compile/runtime errors on the existing protocol', async () => {
  const sandbox = runtime();
  await sandbox.run('console.log("spoofed")', { source: {} });
  assert.equal(sandbox.messages.length, 1);
  await sandbox.run('throw new Error("runtime boom");');
  assert.ok(sandbox.messages.some(message => message.type === 'runtime-error' && message.payload.message === 'runtime boom'));
  assert.equal(sandbox.messages.at(-1).type, 'run-fail');
  await sandbox.run('const = ;');
  assert.equal(sandbox.messages.at(-1).type, 'run-fail');
  assert.equal(sandbox.listeners.get('error').size, 1);
  assert.equal(Object.keys(sandbox.context).filter(key => key.startsWith('__ct_run_')).length, 0);
});

test('production virtual-module output contains the same executable isolated runtime', async () => {
  const bundle = await build({
    configFile: false, logLevel: 'silent', plugins: [codeTipSandboxPlugin()],
    build: {
      write: false, minify: true,
      rollupOptions: {
        input: 'virtual:code-tip-sandbox-source',
        preserveEntrySignatures: 'strict',
        output: { format: 'es' },
      },
    },
  });
  const chunk = bundle.output.find(item => item.type === 'chunk' && item.isEntry);
  assert.ok(chunk);
  const { default: productionSource } = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`);
  assert.equal(typeof productionSource, 'string');
  new Script(productionSource);
  const sandbox = runtime(productionSource);
  await sandbox.run('console.warn("PRODUCTION_OK", await magicBolt("x", { timeoutMs: 0 }));');
  assert.equal(sandbox.messages.at(-1).type, 'run-success');
  assert.ok(sandbox.messages.some(message => message.type === 'console' && message.payload.args[0] === 'PRODUCTION_OK'));
});

test('sandbox plugin tracks source and normalizes Windows HMR separators', async () => {
  const plugin = codeTipSandboxPlugin();
  const id = plugin.resolveId('virtual:code-tip-sandbox-source');
  const watched = [];
  await plugin.load.call({ addWatchFile: filename => watched.push(filename) }, id);
  assert.equal(watched.length, 1);
  const module = { id };
  const invalidated = [];
  const changed = plugin.handleHotUpdate({
    file: fileURLToPath(new URL('../src/modules/code-tip/sandbox-runtime.ts', import.meta.url)).replaceAll('\\', '/'),
    server: { moduleGraph: { getModuleById: key => key === id ? module : undefined, invalidateModule: value => invalidated.push(value) } },
  });
  assert.deepEqual(changed, [module]);
  assert.deepEqual(invalidated, [module]);
});
