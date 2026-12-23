import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import Blockly from 'blockly/core';
import { asTickFlow, compileTickActions, emitTickActions, runTickActions } from '../src/modules/tick-actions.ts';
import { loadTickWorkspace, readTickWorkspace } from '../src/modules/tick-blockly.ts';
import { compileShapeTickActions } from '../src/modules/composition/editor/shape_tick_flow.ts';

const symbols = [{ name: 'n', type: 'Int' }];
const ticks = [0, 1, 2, 3, 4];
const byId = (flow, id) => flow.find(action => action.id === id);

// 所有编辑都作用在 Blockly 的真实连接上，不能通过改源数组让读回测试自行成立。
function workspaceFor(t, raw) {
  const flow = asTickFlow(raw);
  const snapshot = structuredClone(flow);
  const workspace = new Blockly.Workspace();
  t.after(() => workspace.dispose());
  loadTickWorkspace(workspace, flow);
  const block = id => {
    const value = workspace.getBlockById(id);
    assert.ok(value, `missing Blockly block: ${id}`);
    return value;
  };
  const read = () => {
    const result = readTickWorkspace(workspace, flow);
    assert.deepEqual(flow, snapshot, 'workspace editing must not mutate the saved actions');
    assert.ok(result.actions, result.error);
    return result.actions;
  };
  return { workspace, flow, block, read };
}

function scalar(flow) {
  const { actions, errors, scopes } = compileTickActions(flow, symbols);
  assert.deepEqual(errors, []);
  const state = { n: 0 };
  const trace = ticks.map(tick => {
    runTickActions(actions, tick, state);
    assert.deepEqual(Object.keys(state), ['n'], 'locals cannot escape into saved variables');
    return state.n;
  });
  return { trace, kotlin: emitTickActions(actions, 'tick', name => name).join('\n'), scopes };
}

const branch = [
  { id: 'entry', kind: 'entry', next: 'choose' },
  { id: 'join', kind: 'multiply', target: 'n', amount: 2, from: 1, until: 3, next: 'end' },
  { id: 'choose', kind: 'branch', inputs: { condition: 'predicate' }, next: 'win', otherwise: 'join' },
  { id: 'win', kind: 'add', target: 'n', amount: 2, next: 'join' },
  { id: 'predicate', kind: 'expression', expressions: { value: '%1 % 2 == 0' }, inputs: { 'slot-1': 'time' } },
  { id: 'time', kind: 'value', valueType: 'Int', expressions: { value: 'tick' } },
  { id: 'draft', kind: 'subtract', target: 'n', amount: 3, next: 'tail', x: -80, y: 120 },
  { id: 'tail', kind: 'add', target: 'n', amount: 2 },
  { id: 'end', kind: 'end' }
];

function attachDraft({ block, read }) {
  block('choose').getInput('otherwise').connection.connect(block('draft').previousConnection);
  const edited = read();
  assert.equal(byId(edited, 'choose').otherwise, 'draft');
  assert.equal(byId(edited, 'draft').next, 'tail');
  assert.equal(byId(edited, 'tail').next, 'join');
  assert.equal(byId(edited, 'win').next, 'join');
  return edited;
}

test('Blockly separates the branch join from both arms and reconnects a detached statement stack exactly once', t => {
  const view = workspaceFor(t, branch);
  const { block, read, flow } = view;
  assert.equal(block('entry').getNextBlock(), block('choose'));
  assert.equal(block('choose').getNextBlock(), block('join'));
  assert.equal(block('choose').getInputTargetBlock('next'), block('win'));
  assert.equal(block('choose').getInputTargetBlock('otherwise'), null);
  assert.equal(block('win').getNextBlock(), null);
  assert.equal(block('join').getNextBlock(), block('end'));
  assert.equal(block('end').nextConnection, null);
  assert.equal(block('choose').getInputTargetBlock('value:condition'), block('predicate'));
  assert.equal(block('predicate').getInputTargetBlock('value:slot-1'), block('time'));
  assert.equal(block('draft').getParent(), null);
  assert.equal(block('draft').getNextBlock(), block('tail'));
  const before = scalar(read());
  assert.deepEqual(before, scalar(flow));
  assert.deepEqual(before.trace, [2, 4, 12, 24, 26]);
  assert.doesNotMatch(before.kotlin, /n -= 3/);
  const edited = scalar(attachDraft(view));
  assert.deepEqual(edited.trace, [2, 2, 8, 14, 16]);
  assert.match(edited.kotlin, /else \{\s+n -= 3\s+n \+= 2\s+\}/);
  assert.equal(edited.kotlin.match(/n \*= 2/g).length, 1);
  block('draft').previousConnection.disconnect();
  assert.deepEqual(scalar(read()), before);
});

const loops = [
  { id: 'entry', kind: 'entry', next: 'seed' },
  { id: 'seed', kind: 'local', localName: 'acc', valueType: 'Int', expressions: { value: 'tick' }, next: 'range' },
  { id: 'range', kind: 'for', localName: 'i', expressions: { start: '1', end: '6' }, body: 'skip', next: 'each' },
  { id: 'skip', kind: 'branch', expressions: { condition: 'i == 2' }, next: 'continue', otherwise: 'limit' },
  { id: 'continue', kind: 'continue' },
  { id: 'limit', kind: 'branch', expressions: { condition: 'i > 4' }, next: 'break', otherwise: 'sum' },
  { id: 'break', kind: 'break' },
  { id: 'sum', kind: 'add', target: 'acc', inputs: { value: 'index' } },
  { id: 'index', kind: 'value', valueType: 'Int', expressions: { value: 'i' } },
  { id: 'each', kind: 'foreach', localName: 'item', expressions: { collection: 'listOf(2, 3)' }, body: 'plus', next: 'while' },
  { id: 'plus', kind: 'add', target: 'acc', expressions: { value: 'item' } },
  { id: 'while', kind: 'while', expressions: { condition: 'acc < 15' }, body: 'inc', next: 'result' },
  { id: 'inc', kind: 'add', target: 'acc', amount: 1 },
  { id: 'result', kind: 'set', target: 'n', expressions: { value: 'acc' }, next: 'end' },
  { id: 'end', kind: 'end' }
];

test('Blockly preserves loop scope, transfers and iteration limits; moving an index past its loop is diagnosed', t => {
  const { block, read, flow } = workspaceFor(t, loops);
  for (const [id, child] of [['range', 'skip'], ['each', 'plus'], ['while', 'inc']]) {
    assert.equal(block(id).getInputTargetBlock('body'), block(child));
  }
  for (const id of ['continue', 'break']) assert.equal(block(id).nextConnection, null);
  const compiled = scalar(read());
  assert.deepEqual(compiled, scalar(flow));
  assert.deepEqual(compiled.trace, [15, 15, 15, 16, 17]);
  assert.deepEqual(compiled.scopes.index.map(symbol => symbol.name), ['tick', 'n', 'acc', 'i']);
  assert.deepEqual(compiled.scopes.plus.map(symbol => symbol.name), ['tick', 'n', 'acc', 'item']);
  assert.deepEqual(compiled.scopes.result.map(symbol => symbol.name), ['tick', 'n', 'acc']);
  assert.match(compiled.kotlin, /continue@visualLoop[\s\S]+break@visualLoop/);
  assert.match(compiled.kotlin, /while \(visualFlowBudget > 0/);
  const index = block('index').outputConnection;
  index.disconnect();
  block('result').getInput('value:value').connection.connect(index);
  const moved = read();
  assert.equal(byId(moved, 'sum').inputs?.value, undefined);
  assert.equal(byId(moved, 'result').inputs.value, 'index');
  assert.match(compileTickActions(moved, symbols).errors.join('\n'), /没有可用变量 i/);
});

const shared = [
  { id: 'entry', kind: 'entry', next: 'assign' },
  { id: 'assign', kind: 'set', target: 'n', inputs: { value: 'sum' }, next: 'add' },
  { id: 'add', kind: 'add', target: 'n', inputs: { value: 'sum' } },
  { id: 'sum', kind: 'mathAdd', expressions: { 'slot-1': '3' }, inputs: { 'slot-2': 'time' } },
  { id: 'time', kind: 'value', expressions: { value: 'tick' }, valueType: 'Int' }
];

test('Blockly rejects loop transfers moved outside their owner without damaging the original program', t => {
  const { workspace, block, flow, read } = workspaceFor(t, loops);
  const stop = block('break').previousConnection;
  const exit = block('end').previousConnection;
  stop.disconnect();
  exit.disconnect();
  block('result').nextConnection.connect(stop);
  assert.match(readTickWorkspace(workspace, flow).error, /循环体/);
  stop.disconnect();
  block('result').nextConnection.connect(exit);
  block('limit').getInput('next').connection.connect(stop);
  assert.deepEqual(read(), flow);
});

test('Blockly moving a nested value exposes its old literal and preserves its operand across save and reload', t => {
  const { block, read } = workspaceFor(t, [
    { id: 'entry', kind: 'entry', next: 'assign' },
    { id: 'assign', kind: 'set', target: 'n', amount: 7, inputs: { value: 'sum' }, next: 'add' },
    { id: 'add', kind: 'add', target: 'n', amount: 1 },
    { id: 'sum', kind: 'mathAdd', expressions: { 'slot-1': '2' }, inputs: { 'slot-2': 'time' } },
    { id: 'time', kind: 'value', expressions: { value: 'tick' }, valueType: 'Int' }
  ]);
  assert.deepEqual(scalar(read()).trace, [3, 4, 5, 6, 7]);
  const value = block('sum').outputConnection;
  value.disconnect();
  assert.deepEqual(scalar(read()).trace, [8, 8, 8, 8, 8]);
  block('add').getInput('value:value').connection.connect(value);
  const saved = read();
  const moved = scalar(saved);
  assert.deepEqual(moved.trace, [9, 10, 11, 12, 13]);
  assert.match(moved.kotlin, /n = 7\s+n \+= \(2 \+ tick\)/);
  const reopened = workspaceFor(t, JSON.parse(JSON.stringify(saved)));
  assert.equal(reopened.block('sum').getInputTargetBlock('value:slot-2'), reopened.block('time'));
  assert.deepEqual(scalar(reopened.read()), moved);
});

test('Blockly shared-value proxies preserve one stored expression and reject destructive disconnects', t => {
  const { workspace, flow, block, read } = workspaceFor(t, shared);
  const uses = ['assign', 'add'].map(id => block(id).getInputTargetBlock('value:value'));
  assert.ok(uses.includes(block('sum')));
  const proxy = uses.find(value => value !== block('sum'));
  assert.equal(proxy.data, 'sum');
  assert.equal(proxy.isMovable(), false);
  assert.equal(proxy.isDeletable(), false);
  const restored = read();
  assert.equal(restored.length, flow.length);
  assert.deepEqual(['assign', 'add'].map(id => byId(restored, id).inputs.value), ['sum', 'sum']);
  const compiled = scalar(restored);
  assert.deepEqual(compiled, scalar(flow));
  assert.deepEqual(compiled.trace, [6, 8, 10, 12, 14]);
  proxy.outputConnection.disconnect();
  assert.ok(readTickWorkspace(workspace, flow).error);
  assert.deepEqual(flow, asTickFlow(shared));
});

test('Blockly keeps legacy emitter constraints, root sequenced actions and child order symbols separate', t => {
  const emitter = workspaceFor(t, [{ kind: 'emitterDelay', expressions: { value: 'tick - 1' } }]);
  const delay = compileTickActions(emitter.read(), [], false, false, { emitter: true });
  assert.deepEqual(delay.errors, []);
  const state = { delay: 8 };
  assert.deepEqual(ticks.map(tick => { runTickActions(delay.actions, tick, state); return state.delay; }), [8, 8, 1, 2, 3]);
  assert.match(emitTickActions(delay.actions, 'tick', name => name).join('\n'), /> 0\) \{ delay = /);

  const root = workspaceFor(t, [
    { id: 'entry', kind: 'entry', next: 'turn' },
    { id: 'turn', kind: 'composeRotate', inputs: { angle: 'degrees' }, next: 'show' },
    { id: 'degrees', kind: 'value', valueType: 'Int', expressions: { value: '90' } },
    { id: 'show', kind: 'composeReveal', amount: 3, from: 1, until: 1 }
  ]);
  assert.equal(root.block('turn').getInputTargetBlock('value:angle-slot-1'), root.block('degrees'));
  const restored = root.read();
  assert.equal(byId(restored, 'turn').expressions.angle, 'degToRad(%1)');
  const replay = flow => {
    const { errors, actions } = compileTickActions(flow, [], false, true, { sequenced: true });
    assert.deepEqual(errors, []);
    const trace = [];
    for (const tick of [0, 1, 2]) runTickActions(actions, tick, {}, action => trace.push([action.kind, action.amount]));
    const kotlin = emitTickActions(actions, 'tick', name => name, (action, _, inputs) =>
      action.kind === 'composeRotate' ? `rotateAsAxis(${inputs.angle})` : `addMultiple(${action.amount})`).join('\n');
    return { trace, kotlin };
  };
  const result = replay(restored);
  assert.deepEqual(result, replay(root.flow));
  const turn = ['composeRotate', Math.PI / 2];
  assert.deepEqual(result.trace, [turn, turn, ['composeReveal', 3], turn]);
  assert.match(result.kotlin, /rotateAsAxis\([\s\S]+tick >= 1 && tick <= 1\) \{ addMultiple\(3\)/);
  assert.ok(compileTickActions(restored, [], false, true).errors.length);

  const child = workspaceFor(t, [{ kind: 'composeRotate', angleUnit: 'rad', expressions: { angle: 'order * 0.25' } }]);
  const scoped = compileShapeTickActions(child.read(), {}, { allowOrder: true });
  assert.deepEqual(scoped.errors, []);
  const angles = [];
  runTickActions(scoped.actions, 0, { order: 3 }, action => angles.push(action.amount));
  assert.deepEqual(angles, [0.75]);
  assert.match(compileShapeTickActions(child.read(), {}, {}).errors.join('\n'), /order/);
});

test('Kotlin/JVM executes the emitted Blockly programs with the same per-tick values as preview', async t => {
  if (!process.env.GRADLE_HOME) return t.skip('Set GRADLE_HOME to a local Gradle distribution with Kotlin');
  const lib = join(process.env.GRADLE_HOME, 'lib');
  const jars = await readdir(lib);
  const stdlib = jars.find(name => /^kotlin-stdlib-\d.+\.jar$/.test(name));
  if (!stdlib || !jars.some(name => /^kotlin-compiler-embeddable-.+\.jar$/.test(name))) {
    return t.skip('The local Gradle distribution does not include the Kotlin compiler and stdlib');
  }
  const programs = [attachDraft(workspaceFor(t, branch)), workspaceFor(t, loops).read(), workspaceFor(t, shared).read()].map(scalar);
  const bodies = programs.map(({ kotlin }) => `run {
    var n = 0
    for (tick in 0 until ${ticks.length}) {
${kotlin}
        println(n)
    }
}`);
  const dir = await mkdtemp(join(tmpdir(), 'coo-blockly-kotlin-'));
  const source = join(dir, 'Verify.kt');
  const output = join(dir, 'verify.jar');
  t.after(async () => {
    const generated = await readdir(dir);
    if (generated.includes('Verify.kt')) await unlink(source);
    if (generated.includes('verify.jar')) await unlink(output);
    await rmdir(dir);
  });
  await writeFile(source, `fun main() {\n${bodies.join('\n')}\n}\n`);
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  execFileSync(java, ['-cp', join(lib, '*'), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
    '-no-stdlib', '-no-reflect', '-classpath', join(lib, stdlib), '-d', output, source], { timeout: 90000 });
  const actual = execFileSync(java, ['-cp', [output, join(lib, stdlib)].join(delimiter), 'VerifyKt'],
    { encoding: 'utf8', timeout: 15000 });
  assert.deepEqual(actual.trim().split(/\r?\n/).map(Number), programs.flatMap(program => program.trace));
});
