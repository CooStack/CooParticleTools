import test from 'node:test';
import assert from 'node:assert/strict';
import { asTickFlow, compileTickActions, emitTickActions, normalizeTickAction, runTickActions } from '../src/modules/tick-actions.ts';
import { describeTickBlocks, placeTickBlock, placeTickValue, removeTickBlock, repairTickLink } from '../src/modules/tick-blocks.ts';

const action = (id, kind, props) => normalizeTickAction({ id, kind, ...props });
const gap = (owner, index, port = 'next') => ({ owner, port, index });
const value = (owner, key = 'value') => ({ owner, key });
const insert = (flow, block, ...where) => {
  const edit = placeTickBlock(flow, block, gap(...where));
  assert.ok(edit.actions, edit.error);
  return edit.actions;
};
const ids = stack => stack.items.map(item => item.action.id);
function evaluate(flow) {
  const { errors, actions } = compileTickActions(flow, [{ name: 'n', type: 'Int' }]);
  assert.deepEqual(errors, []);
  const state = { n: 0 };
  const result = [0, 1, 2].map(tick => {
    runTickActions(actions, tick, state);
    return state.n;
  });
  return { result, kotlin: emitTickActions(actions, 'tick', name => name).join('\n') };
}

test('editing nested arms rejoins once; moving the whole condition preserves its descendants and detached nodes', () => {
  const original = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'check' },
    { id: 'after', kind: 'multiply', target: 'n', amount: 2, x: 20, y: 40 },
    { id: 'unused', kind: 'set', target: 'x', x: -70 },
    { id: 'check', kind: 'branch', next: 'a', otherwise: 'after', expressions: { condition: 'tick == 0' } },
    { id: 'a', kind: 'add', target: 'n', amount: 1, next: 'after', until: 1 }
  ]);
  const before = JSON.stringify(original);
  const layout = describeTickBlocks(original);
  assert.deepEqual(ids(layout.entry.stacks[0]), ['check', 'after']);
  assert.deepEqual(ids(layout.blocks.get('check').stacks[0]), ['a']);
  assert.deepEqual(evaluate(original).result, [2, 4, 8]);
  const edited = insert(original, action('b', 'add', { target: 'n', amount: 3 }), 'check', 0, 'otherwise');
  assert.deepEqual(evaluate(edited).result, [2, 10, 26]);
  assert.equal(evaluate(edited).kotlin.match(/n \*= 2/g).length, 1);
  assert.equal(JSON.stringify(original), before);
  const moved = insert(edited, edited[3], 'entry', 2);
  assert.deepEqual(evaluate(moved).result, [1, 5, 13]);
  assert.deepEqual(moved[2], original[2]);
  assert.equal(moved[1].x, 20);
  assert.equal(insert(moved, moved[3], 'entry', 2), moved);
  assert.match(placeTickBlock(moved, moved[3], gap('check', 0)).error, /自身/);
  const removed = removeTickBlock(edited, 'check').actions;
  assert.deepEqual(removed.map(item => item.id), ['entry', 'after', 'unused']);
  assert.equal(removed[0].next, 'after');
});

test('nested loop exits stay local; invalid placements do not detach following statements', () => {
  let flow = insert(asTickFlow([]), action('loop', 'for', { localName: 'i', expressions: { end: '3' } }), 'entry', 0);
  flow = insert(flow, action('cond', 'branch', { expressions: { condition: 'i == 1' } }), 'loop', 0, 'body');
  flow = insert(flow, action('skip', 'continue'), 'cond', 0);
  flow = insert(flow, action('sum', 'add', { target: 'n', expressions: { value: 'i' } }), 'cond', 0, 'otherwise');
  assert.deepEqual(evaluate(flow).result, [5, 10, 15]);
  assert.equal(flow.find(item => item.id === 'sum').next, '');
  assert.match(placeTickBlock(flow, flow.find(item => item.id === 'cond'), gap('entry', 0)).error, /循环体/);
  assert.match(placeTickBlock(flow, action('early', 'end'), gap('entry', 0)).error, /末尾/);
  assert.match(placeTickBlock(flow, action('stop', 'break'), gap('entry', 0)).error, /循环体/);
  const again = asTickFlow(JSON.parse(JSON.stringify(flow)));
  assert.deepEqual(evaluate(again), evaluate(flow));
  assert.equal(insert(again, again.find(item => item.id === 'loop'), 'entry', 1), again);
});

test('movable nested values preserve the literal underneath, socket types and shared references', () => {
  let flow = asTickFlow([{ kind: 'set', target: 'n', amount: 7 }, { kind: 'add', target: 'n', amount: 1 }]);
  const sum = action('plus', 'mathAdd', { expressions: { 'slot-1': '2', 'slot-2': '4' } });
  flow = placeTickValue(flow, sum, value('step-1')).actions;
  flow = placeTickValue(flow, action('tick', 'value', { valueType: 'Int', expressions: { value: 'tick' } }), value('plus', 'slot-2')).actions;
  assert.deepEqual(evaluate(flow).result, [3, 4, 5]);
  assert.match(placeTickValue(flow, sum, value('plus', 'slot-1')).error, /自身/);
  assert.match(placeTickValue(flow, sum, value('plus', 'slot-2')).error, /取出/);
  const moved = placeTickValue(flow, sum, value('step-2')).actions;
  assert.deepEqual(evaluate(moved).result, [9, 10, 11]);
  assert.deepEqual(evaluate(removeTickBlock(moved, 'plus').actions).result, [8, 8, 8]);
  moved[1].inputs = { value: 'plus' };
  assert.ok(describeTickBlocks(moved).shared.has('plus'));
  assert.match(removeTickBlock(moved, 'plus').error, /多处/);
  assert.deepEqual(evaluate(moved).result, [4, 6, 8]);
});

test('crossed branches, input cycles and illegal body joins have no lossy block projection', () => {
  const graph = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'outer' },
    { id: 'outer', kind: 'branch', next: 'inner', otherwise: 'a' },
    { id: 'inner', kind: 'branch', next: 'a', otherwise: 'b' },
    { id: 'a', kind: 'set', target: 'n', next: 'b' },
    { id: 'b', kind: 'end' }
  ]);
  assert.match(describeTickBlocks(graph).error, /交叉/);
  assert.ok(placeTickBlock(graph, action('extra', 'local'), gap('entry', 0)).error);
  graph[1] = action('outer', 'while', { body: 'inner', next: 'b' });
  assert.match(describeTickBlocks(graph).error, /循环/);
  graph[1] = action('outer', 'set', { inputs: { value: 'sum' } });
  graph.push(action('sum', 'mathAdd', { inputs: { 'slot-1': 'sum' } }));
  assert.match(describeTickBlocks(graph).error, /参数/);
});

test('detached actions still own their shared value; removing a use never edits the draft', () => {
  const flow = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'live' },
    { id: 'live', kind: 'set', target: 'n', inputs: { value: 'tick' } },
    { id: 'draft', kind: 'set', target: 'n', inputs: { value: 'tick' } },
    { id: 'tick', kind: 'value', valueType: 'Int', expressions: { value: 'tick' } }
  ]);
  assert.equal(describeTickBlocks(flow).shared.has('tick'), true);
  assert.match(removeTickBlock(flow, 'tick').error, /多处/);
  const removed = removeTickBlock(flow, 'live').actions;
  assert.deepEqual(removed.slice(1), flow.slice(2));
  flow[2].next = 'live';
  assert.match(removeTickBlock(flow, 'live').error, /未连接的动作/);
  assert.equal(flow[2].next, 'live');
});

test('comparison templates nest list and arithmetic values and survive a port move', () => {
  let flow = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'cond' },
    { id: 'cond', kind: 'branch', next: 'assign', otherwise: 'end' },
    { id: 'assign', kind: 'add', amount: 1, target: 'n', next: 'end' },
    { id: 'end', kind: 'end' }
  ]);
  const compare = action('compare', 'expression', { expressions: { value: '%1 < %2', 'slot-1': '0', 'slot-2': '0' } });
  const size = action('size', 'listSize', { expressions: { 'slot-1': 'listOf(1, 2)' } });
  const tick = action('time', 'value', { expressions: { value: 'tick' }, valueType: 'Int' });
  flow = placeTickValue(flow, compare, value('cond', 'condition')).actions;
  flow = placeTickValue(flow, size, value('compare', 'slot-2')).actions;
  flow = placeTickValue(flow, tick, value('compare', 'slot-1')).actions;
  assert.deepEqual(evaluate(flow).result, [1, 2, 2]);
  const moved = placeTickValue(flow, tick, value('assign')).actions;
  assert.deepEqual(evaluate(moved).result, [0, 1, 3]);
  assert.deepEqual(evaluate(asTickFlow(JSON.parse(JSON.stringify(moved)))), evaluate(moved));
});

test('independent drafts move or delete as one stack including joins, loop bodies and following actions', () => {
  const flow = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'live' },
    { id: 'live', kind: 'multiply', target: 'n', amount: 2, next: 'end' },
    { id: 'end', kind: 'end' },
    { id: 'then', kind: 'add', target: 'n', amount: 1, next: 'tail' },
    { id: 'repeat', kind: 'for', localName: 'i', expressions: { end: '1' }, body: 'body', next: 'cond' },
    { id: 'body', kind: 'add', target: 'n', inputs: { value: 'one' } },
    { id: 'tail', kind: 'add', target: 'n', amount: 3, x: -80, y: 400 },
    { id: 'cond', kind: 'branch', expressions: { condition: 'tick == 0' }, next: 'then', otherwise: 'tail' },
    { id: 'one', kind: 'value', valueType: 'Int', expressions: { value: '1' } },
    { id: 'other', kind: 'while', expressions: { condition: 'false' } }
  ]);
  const before = JSON.stringify(flow);
  const layout = describeTickBlocks(flow);
  assert.deepEqual(layout.looseStatements.map(item => item.id), ['repeat', 'other']);
  assert.deepEqual(layout.looseStacks.get('repeat').map(item => item.action.id), ['repeat', 'cond', 'tail']);
  assert.equal(layout.needsRepair, false);
  assert.equal(layout.blocks.size, 3);
  assert.equal(layout.firstUse.size, 0);
  assert.equal(layout.looseValues.length, 0);
  assert.ok(placeTickBlock(flow, flow[3], gap('entry', 0)).error);
  assert.ok(removeTickBlock(flow, 'then').error);
  assert.ok(placeTickValue(flow, flow[8], value('live')).error);
  const moved = insert(flow, flow[4], 'entry', 0);
  assert.deepEqual(moved.map(item => item.id), flow.map(item => item.id));
  assert.deepEqual(moved[6], { ...flow[6], next: 'live' });
  assert.deepEqual(describeTickBlocks(moved).looseStatements, [flow[9]]);
  assert.deepEqual(evaluate(moved).result, [12, 34, 78]);
  assert.deepEqual(evaluate(asTickFlow(JSON.parse(JSON.stringify(moved)))), evaluate(moved));
  const removed = removeTickBlock(flow, 'repeat').actions;
  assert.deepEqual(removed, [...flow.slice(0, 3), flow[8], flow[9]]);
  assert.deepEqual(describeTickBlocks(removed).looseValues, [flow[8]]);
  assert.equal(JSON.stringify(flow), before);
});

test('malformed links to values and unrooted value cycles can be repaired without deleting the values', () => {
  const flow = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'live' },
    { id: 'live', kind: 'set', target: 'n', inputs: { value: 'one' } },
    { id: 'one', kind: 'value', valueType: 'Int', expressions: { value: '1' } },
    { id: 'broken', kind: 'for', body: 'one' },
    { id: 'sum', kind: 'mathAdd', inputs: { 'slot-1': 'sum' } }
  ]);
  assert.ok(describeTickBlocks(flow).needsRepair);
  assert.ok(removeTickBlock(flow, 'one').error);
  const fixed = repairTickLink(flow, 'broken', 'body', '').actions;
  assert.ok(describeTickBlocks(fixed).needsRepair);
  const repaired = repairTickLink(fixed, 'sum', 'slot-1', '').actions;
  const layout = describeTickBlocks(repaired);
  assert.equal(layout.needsRepair, false);
  assert.equal(layout.shared.size, 0);
  assert.deepEqual(layout.looseValues.map(item => item.id), ['sum']);
  assert.deepEqual(layout.looseStatements.map(item => item.id), ['broken']);
  assert.deepEqual(evaluate(repaired).result, [1, 1, 1]);
});

test('a draft with a trailing transfer cannot swallow the next statement or escape a loop', () => {
  const flow = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'loop' },
    { id: 'loop', kind: 'for', localName: 'i', expressions: { end: '2' }, body: 'first', next: 'end' },
    { id: 'first', kind: 'add', target: 'n', amount: 1 },
    { id: 'end', kind: 'end' },
    { id: 'inc', kind: 'add', target: 'n', amount: 10, next: 'stop' },
    { id: 'stop', kind: 'break' }
  ]);
  assert.match(placeTickBlock(flow, flow[4], gap('entry', 0)).error, /循环体/);
  assert.match(placeTickBlock(flow, flow[4], gap('loop', 0, 'body')).error, /末尾/);
  assert.deepEqual(evaluate(insert(flow, flow[4], 'loop', 1, 'body')).result, [11, 22, 33]);
});

test('overlapping, cyclic or damaged drafts stay protected until each affected port is repaired', () => {
  const flow = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'live' },
    { id: 'live', kind: 'add', target: 'n', amount: 1, next: 'end' },
    { id: 'end', kind: 'end' },
    { id: 'a', kind: 'set', next: 'tail' }, { id: 'b', kind: 'set', next: 'tail' }, { id: 'tail', kind: 'add' },
    { id: 'toMain', kind: 'set', next: 'live' },
    { id: 'cycle', kind: 'while', body: 'cycle' },
    { id: 'broken', kind: 'set', inputs: { value: 'missing' } },
    { id: 'isolated', kind: 'set' }
  ]);
  const before = JSON.stringify(flow);
  const layout = describeTickBlocks(flow);
  assert.equal(layout.needsRepair, true);
  assert.deepEqual(layout.looseStatements, [flow[9]]);
  for (const item of flow.slice(3, 9)) {
    assert.ok(placeTickBlock(flow, item, gap('entry', 0)).error);
    assert.ok(removeTickBlock(flow, item.id).error);
  }
  assert.match(placeTickBlock(flow, flow[1], gap('entry', 2)).error, /未连接的动作/);
  assert.match(removeTickBlock(flow, 'live').error, /未连接的动作/);
  let repaired = repairTickLink(flow, 'b', 'next', '').actions;
  assert.equal(describeTickBlocks(repaired).needsRepair, true);
  repaired = repairTickLink(repaired, 'cycle', 'body', '').actions;
  repaired = repairTickLink(repaired, 'broken', 'value', '').actions;
  repaired = repairTickLink(repaired, 'toMain', 'next', '').actions;
  assert.equal(describeTickBlocks(repaired).needsRepair, false);
  assert.deepEqual(describeTickBlocks(repaired).looseStatements.map(item => item.id), ['a', 'b', 'toMain', 'cycle', 'broken', 'isolated']);
  assert.deepEqual(evaluate(repaired), evaluate(flow));
  assert.equal(JSON.stringify(flow), before);
});

test('legacy repairs change one link at a time and cannot create execution cycles or overwrite fields', () => {
  const flow = asTickFlow([
    { id: 'entry', kind: 'entry', next: 'outer' },
    { id: 'outer', kind: 'branch', next: 'inner', otherwise: 'inc' },
    { id: 'inner', kind: 'branch', next: 'inc', otherwise: 'end' },
    { id: 'inc', kind: 'add', target: 'n', amount: 3, next: 'end', inputs: { value: 'expr' } },
    { id: 'end', kind: 'end' },
    { id: 'expr', kind: 'mathAdd', inputs: { 'slot-1': 'expr', 'slot-2': 'one' }, expressions: { 'slot-1': '2' } },
    { id: 'one', kind: 'value', valueType: 'Int', expressions: { value: '1' } }
  ]);
  const before = JSON.stringify(flow);
  assert.match(describeTickBlocks(flow).error, /交叉/);
  const partial = repairTickLink(flow, 'outer', 'otherwise', 'end').actions;
  assert.deepEqual(partial[1], { ...flow[1], otherwise: 'end' });
  assert.deepEqual(partial.slice(2), flow.slice(2));
  assert.match(describeTickBlocks(partial).error, /参数/);
  const repaired = repairTickLink(partial, 'expr', 'slot-1', '').actions;
  assert.deepEqual(repaired[5].inputs, { 'slot-2': 'one' });
  assert.equal(describeTickBlocks(repaired).needsRepair, false);
  assert.deepEqual(evaluate(repaired).result, [3, 6, 9]);
  assert.equal(repairTickLink(repaired, 'outer', 'otherwise', 'end').actions, repaired);
  for (const [owner, port, dest] of [
    ['inc', 'next', 'outer'], ['inner', 'otherwise', 'inner'], ['entry', 'next', 'entry'],
    ['inner', 'body', 'inc'], ['inc', 'otherwise', 'end'], ['end', 'next', 'inc'], ['expr', 'next', 'inc'],
    ['inc', 'next', 'one'], ['absent', 'next', 'inc'], ['inc', 'next', 'absent'], ['inc', 'target', ''],
    ['inc', 'value', 'one'], ['expr', 'toString', ''], ['inc', 'slot-1', '']
  ]) assert.ok(repairTickLink(flow, owner, port, dest).error, `${owner} ${port} ${dest}`);
  assert.ok(repairTickLink([...flow, flow[3]], 'inc', 'next', '').error);
  assert.ok(repairTickLink([...flow, action('', 'set')], 'inc', 'next', '').error);
  assert.equal(JSON.stringify(flow), before);
});
