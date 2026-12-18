import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createTreeModel, visibleTreeRows, treeSiblings } from '../src/modules/composition/tree/model.ts';
import { createTreeController } from '../src/modules/composition/tree/actions.ts';
import {
  connectCompositionTree, disconnectCompositionTree, compositionTreeController, compositionTreeModel
} from '../src/modules/composition/tree/bridge.ts';
import { beginTreeDrag } from '../src/modules/composition/tree/drag.ts';

function fixture() {
  let nextId = 0;
  const events = [];
  const host = {
    state: { projectName: '<Project>', cards: [
      { id: 'a', name: '  Root  ', dataType: 'particle_shape', viewPath: [0, 0], shapeChildren: [
        { id: 'group', name: '<Group>', type: 'particle_shape', children: [
          { id: 'leaf', name: 'Leaf', type: 'single', children: [] }
        ] },
        { id: 'sibling', name: 'Sibling', type: 'single', children: [] }
      ] },
      { id: 'b', name: 'Other', dataType: 'single', shapeChildren: [] }
    ] },
    treeCollapsed: new Set(), focusedCardId: 'a', selectedCardIds: new Set(['a']),
    getCardById(id) { return this.state.cards.find(card => card.id === id); },
    getShapeNodeByPath(card, path) {
      let node = { children: card.shapeChildren };
      for (const index of path) node = node?.children?.[index];
      return node;
    },
    pushHistory() { events.push('history'); },
    finishCompositionMove(cancel) { assert.equal(cancel, true); events.push('cancel-move'); },
    syncCompositionMove() { events.push('sync-move'); },
    addCard(type) { events.push(['add', type]); },
    selectCardById(id, append, range) { this.focusedCardId = id; events.push(['select', id, append, range]); },
    setEditorWorkspaceView(view) { events.push(['view', view]); },
    renderCards() { events.push('render'); },
    scheduleSave() { events.push('save'); },
    afterStructureMutate(options) {
      assert.deepEqual(options, { rerenderProject: false, rerenderCards: true, rebuildPreview: true });
      events.push('structure');
    },
    async askThemeConfirm(options) { events.push(['confirm', options]); return true; },
    deleteCardById(id) { this.pushHistory(); this.state.cards = this.state.cards.filter(card => card.id !== id); },
    duplicateCardById(id) { events.push(['duplicate', id]); },
    moveCard(id, direction) { events.push(['move', id, direction]); }
  };
  const domain = {
    createId: () => `copy-${++nextId}`,
    createNode: value => ({ ...value, id: `new-${++nextId}`, children: [] }),
    setPreview: (id, field, checked) => events.push(['preview', id, field, checked])
  };
  let published;
  const controller = createTreeController(host, domain, model => { published = model; });
  return { host, domain, controller, events, model: () => published };
}

test('tree snapshots preserve hierarchy, labels, fold keys and selected descendant without proxying domain state', () => {
  const { host } = fixture();
  host.treeCollapsed.add('a:0');
  host.state.cards[0].previewVisible = false;
  host.state.cards[0].previewSolo = true;
  const model = createTreeModel(host);
  assert.equal(model.projectName, '<Project>');
  assert.equal(model.cards[0].children[0].name, '<Group>');
  assert.equal(model.cards[0].visible, false);
  assert.equal(model.cards[0].solo, true);
  assert.equal(model.cards[0].children[0].children[0].selected, true);
  assert.deepEqual(visibleTreeRows(model).map(row => row.key), ['a', 'a:group', 'a:sibling', 'b']);
  assert.deepEqual(treeSiblings(model, { cardId: 'a', path: [0, 0] }).map(row => row.key), ['a:leaf']);
  host.state.cards[0].name = 'Renamed';
  assert.equal(model.cards[0].name, '  Root  ');
  assert.equal(createTreeModel(host).cards[0].name, 'Renamed');
});

test('typed tree actions preserve root selection modifiers, nested selection saving and workspace/gizmo routing', async () => {
  const { host, controller, events } = fixture();
  await controller.dispatch({ type: 'select', address: { cardId: 'a', path: [] }, append: true, range: true });
  assert.ok(events.some(value => Array.isArray(value) && JSON.stringify(value) === '["select","a",true,true]'));
  assert.deepEqual(host.state.cards[0].viewPath, []);
  events.length = 0;
  await controller.dispatch({ type: 'select', address: { cardId: 'a', path: [0, 0] }, append: true, range: true });
  assert.deepEqual(events, ['cancel-move', ['select', 'a', false, false], ['view', 'cards'], 'render', 'save']);
  events.length = 0;
  await controller.dispatch({ type: 'project' });
  assert.deepEqual(events, ['cancel-move', ['view', 'project'], 'sync-move']);
  await controller.dispatch({ type: 'add-root-shape' });
  await controller.dispatch({ type: 'add-root-particle' });
  assert.ok(events.some(value => Array.isArray(value) && value[1] === 'particle_shape'));
  assert.ok(events.some(value => Array.isArray(value) && value[1] === 'single'));
});

test('nested tree mutations retain history, unique descendant ids and focused paths', async () => {
  const { host, controller, events } = fixture();
  await controller.dispatch({ type: 'duplicate', address: { cardId: 'a', path: [0] } });
  const card = host.state.cards[0];
  assert.equal(card.shapeChildren[1].name, '<Group> 副本');
  assert.notEqual(card.shapeChildren[1].id, card.shapeChildren[0].id);
  assert.notEqual(card.shapeChildren[1].children[0].id, card.shapeChildren[0].children[0].id);
  assert.deepEqual(card.viewPath, [1]);
  await controller.dispatch({ type: 'add-particle', address: { cardId: 'a', path: [1] } });
  assert.deepEqual(card.viewPath, [1, 1]);
  assert.equal(card.shapeChildren[1].children[1].type, 'single');
  await controller.dispatch({ type: 'up', address: { cardId: 'a', path: [1, 1] } });
  assert.deepEqual(card.viewPath, [1, 0]);
  await controller.dispatch({ type: 'delete', address: { cardId: 'a', path: [1, 0] } });
  assert.deepEqual(card.viewPath, [1]);
  assert.equal(events.filter(value => value === 'history').length, 4);
  assert.equal(events.filter(value => value === 'structure').length, 4);
  events.length = 0;
  await controller.dispatch({ type: 'up', address: { cardId: 'a', path: [0] } });
  await controller.dispatch({ type: 'add-shape', address: { cardId: 'a', path: [2] } });
  assert.equal(events.includes('history'), false, 'invalid actions cannot create undo entries');
});

test('root deletion confirms a trimmed name and records history only after acceptance', async () => {
  const { host, controller, events } = fixture();
  const accepted = Promise.withResolvers();
  host.askThemeConfirm = async options => {
    assert.equal(options.message, '确定删除“Root”吗？此操作可通过撤销恢复。');
    return accepted.promise;
  };
  const pending = controller.dispatch({ type: 'delete', address: { cardId: 'a', path: [] } });
  assert.equal(events.includes('history'), false);
  accepted.resolve(false);
  await pending;
  assert.equal(host.state.cards.length, 2);
  host.state.cards[0].name = '  ';
  host.askThemeConfirm = async options => {
    assert.equal(options.message, '确定删除“该卡片”吗？此操作可通过撤销恢复。');
    return true;
  };
  await controller.dispatch({ type: 'delete', address: { cardId: 'a', path: [] } });
  assert.deepEqual(host.state.cards.map(card => card.id), ['b']);
  assert.equal(events.filter(value => value === 'history').length, 1);
});

test('fold and preview actions preserve existing domain callback contracts without history', async () => {
  const { host, controller, events, model } = fixture();
  await controller.dispatch({ type: 'fold', address: { cardId: 'a', path: [0] } });
  assert.equal(host.treeCollapsed.has('a:0'), true);
  assert.equal(model().cards[0].children[0].collapsed, true);
  await controller.dispatch({ type: 'visibility', address: { cardId: 'a', path: [] } });
  await controller.dispatch({ type: 'solo', address: { cardId: 'a', path: [] } });
  assert.ok(events.some(value => JSON.stringify(value) === '["preview","a","visible",false]'));
  assert.ok(events.some(value => JSON.stringify(value) === '["preview","a","solo",true]'));
  assert.equal(events.includes('history'), false);
});

test('tree bridge releases the host and ignores stale publications after unmount or reconnection', () => {
  const first = fixture();
  const old = connectCompositionTree(first.host, first.domain);
  assert.equal(compositionTreeController.value, old);
  disconnectCompositionTree(old);
  old.sync();
  assert.equal(compositionTreeController.value, null);
  assert.deepEqual(compositionTreeModel.value, { projectName: '', cards: [] });
  const second = fixture();
  second.host.state.projectName = 'New document';
  const current = connectCompositionTree(second.host, second.domain);
  disconnectCompositionTree(old);
  old.sync();
  assert.equal(compositionTreeController.value, current);
  assert.equal(compositionTreeModel.value.projectName, 'New document');
  disconnectCompositionTree(current);
});

function dragFixture(t) {
  class ElementStub extends EventTarget {
    captured = false;
    setPointerCapture() { this.captured = true; }
    hasPointerCapture() { return this.captured; }
    releasePointerCapture() { this.captured = false; }
  }
  const window = new EventTarget();
  const classes = new Set();
  const row = new ElementStub();
  const handle = new ElementStub();
  const stack = { scrollTop: 0, getBoundingClientRect: () => ({ top: 0, bottom: 100, left: 0, right: 100 }) };
  const frames = new Map();
  let frameId = 0;
  for (const [key, value] of Object.entries({
    HTMLElement: ElementStub,
    window,
    document: { body: { classList: { add: value => classes.add(value), remove: value => classes.delete(value) } },
      elementFromPoint: () => row },
    requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame: id => frames.delete(id)
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
  }
  const updates = [], reorders = [];
  let suppressed = 0;
  const source = { cardId: 'a', path: [0] };
  const target = { cardId: 'a', path: [1] };
  const cancel = beginTreeDrag({
    currentTarget: handle, button: 0, pointerId: 1, clientX: 50, clientY: 50,
    preventDefault() {}, stopPropagation() {}
  }, 'source', source, {
    root: { contains: element => element === row }, stack,
    rowAt: () => ({ key: 'target', address: target, element: {
      getBoundingClientRect: () => ({ y: 70, height: 30 })
    } }),
    publish: value => updates.push(value),
    reorder: (...args) => reorders.push(args)
  }, () => { suppressed++; });
  const send = (type, values = {}) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { pointerId: 1, clientX: 50, clientY: 50, ...values });
    window.dispatchEvent(event);
  };
  return { send, frames, classes, stack, handle, target, updates, reorders, cancel, suppressed: () => suppressed };
}

test('Vue tree drag retains five-pixel threshold, edge autoscroll and a single sibling reorder', t => {
  const fixture = dragFixture(t);
  fixture.send('pointermove', { clientX: 54 });
  assert.equal(fixture.frames.size, 0);
  assert.deepEqual(fixture.updates, []);
  fixture.send('pointermove', { clientY: 95 });
  assert.equal(fixture.classes.has('reordering-composition'), true);
  const callback = fixture.frames.values().next().value;
  fixture.frames.clear();
  callback();
  assert.equal(fixture.stack.scrollTop, 10);
  assert.deepEqual(fixture.updates.at(-1), { source: 'source', target: 'target', after: true });
  fixture.send('pointerup');
  assert.equal(fixture.reorders.length, 1);
  assert.equal(fixture.reorders[0][2], true);
  assert.equal(fixture.suppressed(), 1);
  assert.equal(fixture.handle.captured, false);
  assert.equal(fixture.frames.size, 0);
  fixture.send('pointermove', { clientY: 90 });
  fixture.send('pointerup');
  assert.equal(fixture.reorders.length, 1);
});

for (const reason of ['Escape', 'pointercancel', 'lostpointercapture', 'blur', 'unmount']) {
  test(`Vue tree drag ${reason} cancels without mutation and releases capture/listeners`, t => {
    const fixture = dragFixture(t);
    fixture.send('pointermove', { clientY: 95 });
    if (reason === 'Escape') fixture.send('keydown', { key: 'Escape' });
    else if (reason === 'lostpointercapture') fixture.handle.dispatchEvent(new Event(reason));
    else if (reason === 'unmount') fixture.cancel();
    else fixture.send(reason);
    fixture.send('pointerup');
    assert.deepEqual(fixture.reorders, []);
    assert.deepEqual(fixture.updates.at(-1), { source: null, target: null, after: false });
    assert.equal(fixture.handle.captured, false);
    assert.equal(fixture.classes.size, 0);
    assert.equal(fixture.frames.size, 0);
  });
}

test('Composition hierarchy uses Vue components/events and never replaces the tree root with HTML', async () => {
  const read = relative => readFile(new URL(relative, import.meta.url), 'utf8');
  const [page, tree, row, mixin, main] = await Promise.all([
    read('../src/pages/composition/CompositionEditor.vue'),
    read('../src/components/composition/CompositionTree.vue'),
    read('../src/components/composition/CompositionTreeRow.vue'),
    read('../src/modules/composition/editor/composition_tree_mixin.ts'),
    read('../src/modules/composition/editor/main.ts')
  ]);
  assert.match(page, /<CompositionTree\s*\/>/);
  assert.match(row, /v-for="child in row\.children"/);
  assert.match(row, /@pointerdown=/);
  assert.match(row, /@contextmenu\.prevent\.stop=/);
  assert.match(tree, /disconnectCompositionTree\(controller\.value\)/);
  assert.doesNotMatch(tree + row, /v-html|innerHTML|@ts-nocheck|\bany\b/);
  assert.doesNotMatch(mixin, /renderCompositionTree|showTreeMenu|handleTreeAction|compositionLayersRoot\.addEventListener/);
  assert.doesNotMatch(main, /compositionLayersRoot(?:\?\.|\.)innerHTML\s*=|compositionLayersRoot\?\.addEventListener/);
  assert.equal((main.match(/this\.syncCompositionTree\(\)/g) || []).length, 2);
});
