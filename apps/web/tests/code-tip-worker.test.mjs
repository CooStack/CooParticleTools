import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { createContext, runInContext } from 'node:vm';
import test from 'node:test';

const require = createRequire(import.meta.url);
const compilerSource = readFileSync(require.resolve('typescript/lib/typescript.js'), 'utf8');
const workerSource = stripTypeScriptTypes(readFileSync(
  new URL('../src/modules/code-tip/compilerWorker.ts', import.meta.url), 'utf8'
));
const localUrl = 'https://app.example/assets/typescript-local.js';

function createWorker(fail = false) {
  const responses = [];
  const requests = [];
  const context = createContext({
    console,
    postMessage: message => responses.push(message),
    importScripts(url) {
      requests.push(url);
      assert.equal(url, localUrl);
      if (fail) throw new Error('Compiler asset unavailable');
      runInContext(compilerSource, context);
    }
  });
  context.self = context;
  runInContext(workerSource, context);
  return { context, responses, requests };
}

test('CodeTip classic worker loads the local pinned compiler and preserves output contracts', async () => {
  const { context, responses, requests } = createWorker();
  await context.onmessage({ data: {
    type: 'compile', id: 'first', compilerUrl: localUrl,
    payload: { language: 'typescript', code: 'const answer: number = 42;', sourceMap: true }
  } });
  assert.equal(context.ts.version, '5.9.3');
  assert.equal(responses[0].type, 'compile:result');
  assert.equal(responses[0].id, 'first');
  assert.equal(responses[0].result.errors.length, 0);
  assert.match(responses[0].result.code, /const answer = 42;/);
  assert.ok(responses[0].result.sourcemap);
  await context.onmessage({ data: {
    type: 'compile', id: 'second', compilerUrl: localUrl,
    payload: { language: 'typescript', code: 'const = ;' }
  } });
  assert.equal(responses[1].type, 'compile:result');
  assert.ok(responses[1].result.errors.length > 0);
  assert.deepEqual(requests, [localUrl]);
});

test('CodeTip worker reports local compiler load failures without hanging requests', async () => {
  const { context, responses } = createWorker(true);
  await context.onmessage({ data: {
    type: 'compile', id: 'failed', compilerUrl: localUrl, payload: {}
  } });
  assert.equal(responses[0].type, 'compile:error');
  assert.equal(responses[0].id, 'failed');
  assert.equal(responses[0].error.message, 'Compiler asset unavailable');
});
