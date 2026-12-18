const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isWorkspacePopoutUrl, workspacePopoutOptions, restoreWorkspacePopoutBounds } = require('../src/workspace-popout');

test('only the same-origin workspace shell is allowed to become a native popout', () => {
  const base = 'http://127.0.0.1:7604/';
  assert.equal(isWorkspacePopoutUrl(`${base}workspace-popout.html`, base), true);
  for (const url of [
    'https://example.com/workspace-popout.html',
    'http://127.0.0.1:7605/workspace-popout.html',
    `${base}generator`,
    `${base}workspace-popout.html?redirect=1`,
    `${base}workspace-popout.html#other`,
    'javascript:alert(1)',
    'about:blank',
  ]) assert.equal(isWorkspacePopoutUrl(url, base), false, url);
  assert.equal(isWorkspacePopoutUrl('http://localhost/tools/workspace-popout.html', 'http://localhost/tools/'), true);
  assert.equal(isWorkspacePopoutUrl('invalid', undefined), false);
});

test('workspace windows are resizable native child windows without Node access', () => {
  const parent = {};
  const result = workspacePopoutOptions(parent, '#151719');
  assert.equal(result.action, 'allow');
  assert.equal(result.overrideBrowserWindowOptions.parent, parent);
  assert.equal(result.overrideBrowserWindowOptions.frame, true);
  assert.equal(result.overrideBrowserWindowOptions.webPreferences.nodeIntegration, false);
  assert.equal(result.overrideBrowserWindowOptions.webPreferences.contextIsolation, true);
  assert.equal(result.overrideBrowserWindowOptions.webPreferences.sandbox, true);
});

test('native popouts retain absolute coordinates including negative monitor offsets and content size', () => {
  const { overrideBrowserWindowOptions: options } = workspacePopoutOptions({}, '#151719',
    'left=-1700,top=-120,width=640,height=480');
  assert.deepEqual({ x: options.x, y: options.y, width: options.width, height: options.height },
    { x: -1700, y: -120, width: 640, height: 480 });
  assert.equal(options.useContentSize, true);
});

test('malformed window features do not inject native window options', () => {
  const { overrideBrowserWindowOptions: options } = workspacePopoutOptions({}, '#151719',
    'left=NaN,top=100,width=-20,height=Infinity,nodeIntegration=true,frame=false');
  for (const key of ['x', 'y', 'width', 'height']) assert.equal(options[key], undefined);
  assert.equal(options.frame, true);
  assert.equal(options.webPreferences.nodeIntegration, false);
});

test('popout geometry waits for monitor DPI initialization and corrects native frame rounding', async () => {
  const calls = [];
  let ready;
  const child = {
    once(event, callback) { assert.equal(event, 'ready-to-show'); ready = callback; },
    isDestroyed: () => false,
    setPosition: (...args) => calls.push(['position', ...args]),
    setContentSize: (...args) => calls.push(['content', ...args]),
    getContentBounds: () => ({ width: 450, height: 596 }),
    getBounds: () => ({ width: 465, height: 633 }),
    setBounds: bounds => calls.push(['bounds', bounds]),
  };
  restoreWorkspacePopoutBounds(child, { x: -1700, y: -120, width: 450, height: 600 });
  assert.deepEqual(calls, []);
  ready();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [
    ['position', -1700, -120],
    ['content', 450, 600],
    ['bounds', { width: 465, height: 637 }],
  ]);
});
