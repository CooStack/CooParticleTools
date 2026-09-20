const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { runWindowCommand, readWindowState, installWindowStateEvents } = require('../src/window-controls');

function fixture() {
  const window = new EventEmitter();
  Object.assign(window, {
    maximized: false, fullScreen: false, destroyed: false, calls: [], sent: [],
    isDestroyed() { return this.destroyed; },
    isMaximized() { return this.maximized; },
    isFullScreen() { return this.fullScreen; },
    minimize() { this.calls.push('minimize'); },
    maximize() { this.maximized = true; this.emit('maximize'); },
    unmaximize() { this.maximized = false; this.emit('unmaximize'); },
    setFullScreen(value) { this.fullScreen = value; this.emit('leave-full-screen'); },
    close() { this.calls.push('close'); this.emit('close', { preventDefault() {} }); }
  });
  window.webContents = { isDestroyed: () => window.destroyed, send: (...args) => window.sent.push(args) };
  return window;
}
test('window controls minimize, restore from maximize/fullscreen, reject arbitrary commands', () => {
  const window = fixture();
  assert.equal(runWindowCommand(window, 'minimize').ok, true);
  assert.deepEqual(window.calls, ['minimize']);
  assert.equal(runWindowCommand(window, 'toggle-maximize').maximized, true);
  assert.equal(runWindowCommand(window, 'toggle-maximize').maximized, false);
  window.fullScreen = true;
  assert.equal(runWindowCommand(window, 'toggle-maximize').fullScreen, false);
  assert.deepEqual(runWindowCommand(window, 'destroy'), { ok: false });
  window.destroyed = true;
  assert.deepEqual(runWindowCommand(window, 'close'), { ok: false });
  assert.deepEqual(readWindowState(null), { maximized: false, fullScreen: false });
});
test('close keeps the cancellable close/save guard and state subscriptions are cleaned up', () => {
  const window = fixture();
  let guarded = 0;
  window.on('close', event => { event.preventDefault(); guarded++; });
  installWindowStateEvents(window);
  runWindowCommand(window, 'toggle-maximize');
  assert.deepEqual(window.sent[0], ['shell:window-state', { maximized: true, fullScreen: false }]);
  runWindowCommand(window, 'close');
  assert.equal(guarded, 1);
  assert.equal(window.destroyed, false);
  window.emit('closed');
  assert.equal(window.listenerCount('maximize'), 0);
});
