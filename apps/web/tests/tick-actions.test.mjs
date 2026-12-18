import assert from 'node:assert/strict';
import test from 'node:test';
import { asTickFlow, compileTickActions, emitTickActions, normalizeTickActions, runTickActions, tickActionInputPorts, tickActionsReadTick } from '../src/modules/tick-actions.ts';
import { installPreviewRuntimeMethods } from '../src/modules/composition/editor/preview_runtime_mixin.ts';
import { normalizeCompositionProject } from '../src/modules/composition/editor/model.ts';

test('default Tick graph connects directly to End without generating a runtime callback', () => {
  const flow = asTickFlow([]);
  assert.deepEqual(flow.map(({ id, kind, next }) => [id, kind, next]), [['entry', 'entry', 'end'], ['end', 'end', '']]);
  assert.deepEqual(compileTickActions(flow).actions, []);
});

test('straight-line Tick uses readable locals without shadowing generated names', () => {
  const variables = [{ name: 'result', type: 'Double' }];
  const { actions, errors } = compileTickActions([
    { kind: 'local', localName: 'visualOperand', valueType: 'Vec3', expressions: { value: 'Vec3(1, 2, 3)' } },
    { kind: 'add', target: 'visualOperand', expressions: { value: 'Vec3(1, 1, 1)' } },
    { kind: 'local', localName: 'kotlin', valueType: 'Double', expressions: { value: 'visualOperand.x' } },
    { kind: 'set', target: 'result', expressions: { value: 'sin(kotlin)' } }
  ], variables);
  assert.deepEqual(errors, []);
  const kotlin = emitTickActions(actions, 'visualTickIndex', name => `this.${name}`).join('\n');
  assert.match(kotlin, /var visualOperand: Vec3/);
  assert.match(kotlin, /val __tickOperand = Vec3\(1\.0, 1\.0, 1\.0\)\s+visualOperand = Vec3\(visualOperand\.x \+ __tickOperand\.x,/);
  assert.match(kotlin, /var (__tickLocal\d+): Double = \(visualOperand\)\.x\s+this\.result = kotlin\.math\.sin\(\1\)/);
  assert.doesNotMatch(kotlin, /visualFlowNode|visualTickIndex/);
  assert.equal(tickActionsReadTick(actions), false);
});

test('Tick counter is needed for explicit bounds and transitive input reads, but not default bounds', () => {
  const variables = [{ name: 'result', type: 'Double' }];
  const track = raw => tickActionsReadTick(compileTickActions(raw, variables).actions);
  assert.equal(track([{ kind: 'set', target: 'result', from: 0, until: -1, expressions: { value: '3.14 / 32' } }]), false);
  assert.equal(track([{ kind: 'set', target: 'result', from: 1 }]), true);
  assert.equal(track([{ kind: 'set', target: 'result', until: 0 }]), true);
  assert.equal(track([
    { id: 'entry', kind: 'entry', next: 'set' },
    { id: 'set', kind: 'set', target: 'result', expressions: { value: '%1 / 32' }, inputs: { 'value-slot-1': 'read' } },
    { id: 'read', kind: 'value', valueType: 'Double', expressions: { value: 'tick' } }
  ]), true);
});

test('data nodes chain two operands and pass results through expression placeholders to a real assignment', () => {
  const source = [
    { id: 'entry', kind: 'entry', next: 'set' },
    { id: 'set', kind: 'set', target: 'result', next: 'end', inputs: { value: 'math' } },
    { id: 'math', kind: 'mathMultiply', inputs: { 'slot-1': 'sum', 'slot-2': 'length' } },
    { id: 'sum', kind: 'expression', expressions: { value: 'if (%3) %1 + %2 else %2', 'slot-2': '2', 'slot-3': 'tick >= 2' }, inputs: { 'slot-1': 'initial' } },
    { id: 'initial', kind: 'value', valueType: 'Double', expressions: { value: 'factor' } },
    { id: 'length', kind: 'vectorLength', inputs: { 'slot-1': 'get' } },
    { id: 'get', kind: 'listGet', expressions: { 'slot-1': 'listOf(Vec3(3, 4, 0))' } },
    { id: 'end', kind: 'end' }
  ];
  const vars = [{ name: 'result', type: 'Double' }, { name: 'factor', type: 'Double' }];
  const { actions, errors } = compileTickActions(source, vars);
  assert.deepEqual(errors, []);
  const state = { result: 0, factor: 5 };
  runTickActions(actions, 2, state);
  assert.equal(state.result, 35);
  assert.equal(state.factor, 5);
  runTickActions(actions, 0, state);
  assert.equal(state.result, 10);
  assert.match(emitTickActions(actions, 'tick', name => name).join('\n'), /result = .*factor .*getOrElse.*kotlin\.math\.sqrt/);
  assert.deepEqual(tickActionInputPorts(source[3]).map(port => port.label), ['%1', '%2', '%3']);
  const constant = { kind: 'expression', expressions: { value: '1 + 2' } };
  assert.deepEqual(tickActionInputPorts(constant), []);

  source[3].expressions.value = 'factor';
  assert.match(compileTickActions(source, vars).errors.join('\n'), /factor/);
  source[3].expressions.value = '%7';
  assert.match(compileTickActions(source, vars).errors.join('\n'), /%7 未连接/);
  source[3].expressions.value = '%1';
  source[3].inputs['slot-1'] = 'math';
  assert.match(compileTickActions(source, vars).errors.join('\n'), /不能形成环/);
});

test('action parameter expressions expose only their own numbered data ports', () => {
  const graph = [
    { id: 'entry', kind: 'entry', next: 'rotate' },
    { id: 'rotate', kind: 'composeRotate', angleUnit: 'rad', expressions: { angle: 'if (%1) %2 + 2.0 else 0.0' },
      inputs: { 'angle-slot-1': 'condition', 'angle-slot-2': 'degrees' } },
    { id: 'condition', kind: 'value', valueType: 'Boolean', expressions: { value: 'tick >= 2' } },
    { id: 'degrees', kind: 'mathMultiply', expressions: { 'slot-1': '15', 'slot-2': '2' } }
  ];
  assert.deepEqual(tickActionInputPorts(graph[1]).map(({ key, template }) => [key, template]),
    [['angle', true], ['angle-slot-1', undefined], ['angle-slot-2', undefined]]);
  const program = compileTickActions(graph, [], false, true);
  assert.deepEqual(program.errors, []);
  const received = [];
  for (let tick = 0; tick < 3; tick++) runTickActions(program.actions, tick, {}, action => received.push(action.amount));
  assert.deepEqual(received, [0, 0, 32]);
  assert.match(emitTickActions(program.actions, 'tick', n => n, (_action, _operand, inputs) => `rotate(${inputs.angle})`).join('\n'),
    /rotate\(\(if \(\(tick >= 2\)\).*15 \* 2.*else 0\.0\)\)/);
});

test('old rotation angles migrate once, including direct links and named operands', () => {
  const graph = [
    { id: 'entry', kind: 'entry', next: 'constant' },
    { id: 'constant', kind: 'composeRotate', amount: 90, next: 'linked' },
    { id: 'linked', kind: 'composeRotate', inputs: { angle: 'degrees', 'angle-slot-1': 'stale' }, expressions: { angle: '%1' }, next: 'named' },
    { id: 'named', kind: 'composeRotate', angleOperand: 'spin', next: 'expression' },
    { id: 'expression', kind: 'composeRotate', expressions: { angle: '%1 / 2' }, inputs: { 'angle-slot-1': 'degrees' } },
    { id: 'degrees', kind: 'value', valueType: 'Int', expressions: { value: '180' } }
  ];
  const migrated = normalizeTickActions(graph);
  assert.deepEqual(normalizeTickActions(migrated), migrated);
  assert.equal(migrated[1].angleUnit, 'rad');
  assert.deepEqual(migrated[2].inputs, { 'angle-slot-1': 'degrees' });
  const { actions, errors } = compileTickActions(migrated, [{ name: 'spin', type: 'Double' }], false, true);
  assert.deepEqual(errors, []);
  const angles = [];
  runTickActions(actions, 0, { spin: -90 }, action => angles.push(action.amount));
  assert.deepEqual(angles, [Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 2]);
});

test('degree conversion node can wire into a radian rotation', () => {
  const flow = [
    { id: 'entry', kind: 'entry', next: 'rotate' },
    { id: 'rotate', kind: 'composeRotate', angleUnit: 'rad', inputs: { angle: 'conversion' } },
    { id: 'conversion', kind: 'mathDegToRad', expressions: { 'slot-1': '-90' } }
  ];
  const { actions, errors } = compileTickActions(flow, [], false, true);
  assert.deepEqual(errors, []);
  assert.equal(tickActionInputPorts(flow[1])[0].label, '弧度 (rad)');
  assert.equal(tickActionInputPorts(flow[2])[0].label, '角度 (°)');
  const angles = [];
  runTickActions(actions, 0, {}, action => angles.push(action.amount));
  assert.deepEqual(angles, [-Math.PI / 2]);
  assert.match(emitTickActions(actions, 'tick', name => name, (_action, _operand, inputs) => `rotateAsAxis(${inputs.angle})`).join('\n'),
    /^rotateAsAxis\(Math\.toRadians\(/);
});
test('tick actions validate writable targets and preserve Kotlin Int/Float semantics', () => {
  const variables = [
    { name: 'phase', type: 'Int' }, { name: 'fade', type: 'Float' },
    { name: 'locked', type: 'Double', mutable: false }, { name: 'direction', type: 'Vec3' }
  ];
  const invalid = compileTickActions([
    { kind: 'set', target: 'locked' }, { kind: 'add', target: 'direction', operand: 'phase' }, { kind: 'add', target: 'missing' },
    { kind: 'set', target: 'phase', amount: 2.5 }, { kind: 'translate' },
    { kind: 'add', target: 'fade', from: 3, until: 2 }
  ], variables);
  assert.equal(invalid.errors.length, 6);
  const { actions } = compileTickActions([
    { kind: 'multiply', target: 'phase', amount: 16777217 },
    { kind: 'add', target: 'fade', amount: 0.1 }
  ], variables);
  const state = { phase: 16777217, fade: 0.2 };
  runTickActions(actions, 0, state);
  assert.equal(state.phase, 33554433);
  assert.equal(state.fade, Math.fround(Math.fround(0.2) + Math.fround(0.1)));
});

test('vector arithmetic, conversions and constants share a typed flow', () => {
  const { actions, errors } = compileTickActions([
    { kind: 'convert', target: 'factor', operand: 'text' },
    { kind: 'divide', target: 'vector', operand: 'divisor' },
    { kind: 'modulo', target: 'factor', amount: 3 },
    { kind: 'convert', target: 'converted', operand: 'vector' }
  ], [
    { name: 'text', type: 'String', mutable: false },
    { name: 'factor', type: 'Int' },
    { name: 'divisor', type: 'Vec3', mutable: false },
    { name: 'vector', type: 'Vec3' },
    { name: 'converted', type: 'Vector3f' }
  ]);
  assert.deepEqual(errors, []);
  const state = { factor: 1, vector: { x: 4, y: 10, z: 1 } };
  runTickActions(actions, 0, state, undefined, { text: '8', divisor: { x: 2, y: 0, z: 3 } });
  assert.equal(state.factor, 2);
  assert.deepEqual(state.vector, { x: 2, y: 10, z: 1 / 3 });
  assert.deepEqual(state.converted, { x: 2, y: 10, z: Math.fround(1 / 3) });
  const kotlin = emitTickActions(actions, 'tick', name => `this.${name}`, undefined, undefined, 'Vec3d').join('\n');
  assert.match(kotlin, /this\.text\.trim\(\)\.toIntOrNull\(\)/);
  assert.match(kotlin, /Vec3d\(/);
  assert.match(kotlin, /Vector3f\(/);
});

test('Composition facing and spin read separate symbols and use the API yaw/pitch frames', () => {
  class Preview {}
  installPreviewRuntimeMethods(Preview, { U: {}, int: Math.trunc, normalizeAlphaHelperConfig: (cfg, fallback) => cfg ?? fallback });
  const app = new Preview();
  app.parseJsVec = value => value;
  app.resolveCompositionAxisDirection = () => ({ x: 0, y: 1, z: 0 });
  app.state = normalizeCompositionProject({
    compositionType: 'sequenced',
    globalVars: [{ name: 'direction', type: 'RelativeLocation' }],
    globalConsts: [{ name: 'rollDegrees', type: 'Double' }, { name: 'batch', type: 'Int' }],
    tickActions: [
      { kind: 'composeFaceSpin', operand: 'direction', angleOperand: 'rollDegrees' },
      { kind: 'composeReveal', operand: 'batch', from: 1 }
    ]
  });
  const vars = { direction: { x: 1, y: 0, z: 0 }, rollDegrees: 90, batch: 2 };
  const actions = app.buildPreviewRuntimeActions(0, [], { scope: 'display' });
  app.applyExpressionGlobalsOnce(actions, 0, 0, vars);
  assert.equal(vars.__tickFlowVisible, undefined);
  assert.deepEqual(vars.__tickFlowAxis, [1, 0, 0]);
  assert.ok(vars.__tickFlowQuaternion.every((value, index) => Math.abs(value - [Math.SQRT1_2, Math.SQRT1_2, 0, 0][index]) < 1e-12));
  app.applyExpressionGlobalsOnce(actions, 1, 1, vars);
  assert.equal(vars.__tickFlowVisible, 2);
});

test('Composition restores visual actions and runs them only in the project tick scope', () => {
  class Preview {}
  installPreviewRuntimeMethods(Preview, { U: {}, int: Math.trunc, normalizeAlphaHelperConfig: (cfg, fallback) => cfg ?? fallback });
  const app = new Preview();
  app.parseJsVec = value => value;
  app.resolveCompositionAxisDirection = () => ({ x: 0, y: 1, z: 0 });
  app.state = normalizeCompositionProject({
    globalVars: [{ name: 'phase', type: 'Double', value: '1.0', mutable: true }],
    tickActions: [{ kind: 'add', target: 'phase', amount: 2, from: 1, until: 2 }]
  });
  const runtime = { phase: 1 };
  const actions = app.buildPreviewRuntimeActions(0, [], { scope: 'display' });
  for (let tick = 0; tick <= 3; tick++) app.applyExpressionGlobalsOnce(actions, tick, tick, runtime);
  assert.equal(runtime.phase, 5);
  app.applyExpressionGlobalsOnce(app.buildPreviewRuntimeActions(2, [], { scope: 'shape_display' }), 2, 2, runtime);
  assert.equal(runtime.phase, 5);
});

test('a transform action ignores a stale variable target in saved data', () => {
  const { actions } = compileTickActions([{ kind: 'translate', target: 'phase', vector: { x: 2 } }], [{ name: 'phase', type: 'Double' }], true);
  const variables = { phase: 1 };
  const transformed = [];
  runTickActions(actions, 0, variables, action => transformed.push(action.vector.x));
  assert.deepEqual(transformed, [2]);
  assert.equal(variables.phase, 1);
});

test('flow branches follow the connected outputs, not file or visual order', () => {
  const raw = [
    { id: 'entry', kind: 'entry', next: 'branch' },
    { id: 'unused', kind: 'set', target: 'notInProject' },
    { id: 'join', kind: 'multiply', target: 'phase', amount: 2, next: 'code' },
    { id: 'else', kind: 'add', target: 'phase', amount: 100, next: 'join' },
    { id: 'then', kind: 'add', target: 'phase', amount: 1, next: 'join' },
    { id: 'branch', kind: 'branch', comparison: '<', amount: 1, next: 'then', otherwise: 'else' },
    { id: 'code', kind: 'kotlin', source: 'println("manual operation")' }
  ];
  const variables = [{ name: 'phase', type: 'Int' }];
  const state = { phase: 0 };
  const { actions, errors } = compileTickActions(JSON.parse(JSON.stringify(raw)), variables);
  assert.deepEqual(errors, []);
  const transforms = [];
  runTickActions(actions, 0, state, item => transforms.push(item));
  assert.equal(state.phase, 2);
  runTickActions(actions, 1, state, item => transforms.push(item));
  assert.equal(state.phase, 204);
  assert.deepEqual(transforms, [], 'Kotlin source must not execute in the web preview');
  const kotlin = emitTickActions(actions, 'tick', name => `this.${name}`).join('\n');
  assert.equal(kotlin, `if (tick < 1) {
    this.phase += 1
} else {
    this.phase += 100
}
this.phase *= 2`);
  assert.doesNotMatch(kotlin, /println\("manual operation"\)/);
  assert.doesNotMatch(kotlin, /notInProject/);
  raw.find(action => action.id === 'join').next = 'branch';
  assert.match(compileTickActions(raw, variables).errors.join('\n'), /不能形成环/);
});

test('nested branches emit common actions only once and finish a branch at End', () => {
  const variables = [{ name: 'phase', type: 'Int' }];
  const graph = [
    { id: 'entry', kind: 'entry', next: 'outer' },
    { id: 'outer', kind: 'branch', expressions: { condition: 'tick > 0' }, next: 'inner', otherwise: 'end' },
    { id: 'inner', kind: 'branch', expressions: { condition: 'tick % 2 == 0' }, next: 'add', otherwise: 'join' },
    { id: 'add', kind: 'add', target: 'phase', amount: 10, next: 'join' },
    { id: 'join', kind: 'multiply', target: 'phase', amount: 2, next: 'end' },
    { id: 'end', kind: 'end' }
  ];
  const { actions, errors } = compileTickActions(graph, variables);
  assert.deepEqual(errors, []);
  assert.equal(emitTickActions(actions, 'tick', name => name).join('\n'), `if (tick > 0) {
    if ((tick % 2) == 0) {
        phase += 10
    }
    phase *= 2
}`);
  for (const [tick, expected] of [[0, 1], [1, 2], [2, 22]]) {
    const state = { phase: 1 };
    runTickActions(actions, tick, state);
    assert.equal(state.phase, expected);
  }
  graph.find(action => action.id === 'outer').otherwise = 'add';
  const crossed = compileTickActions(graph, variables);
  assert.deepEqual(crossed.errors, []);
  assert.match(emitTickActions(crossed.actions, 'tick', name => name).join('\n'), /when \(visualFlowNode\)/);
});

test('existing linear actions are wired in order without losing their tick ranges', () => {
  const raw = [{ kind: 'set', target: 'n', amount: 3, from: 1 }, { kind: 'add', target: 'n', amount: 2, until: 1 }];
  const flow = asTickFlow(raw);
  assert.deepEqual(flow.map(action => action.next), ['step-1', 'step-2', '']);
  const vars = [{ name: 'n', type: 'Int' }];
  const original = { n: 0 }, wired = { n: 0 };
  for (let tick = 0; tick < 4; tick++) {
    runTickActions(compileTickActions(raw, vars).actions, tick, original);
    runTickActions(compileTickActions(flow, vars).actions, tick, wired);
    assert.deepEqual(wired, original);
  }
});

test('Float conditions compare both sides using Kotlin Float precision', () => {
  const flow = [
    { id: 'entry', kind: 'entry', next: 'condition' },
    { id: 'condition', kind: 'branch', target: 'opacity', comparison: '==', amount: 0.1, next: 'set' },
    { id: 'set', kind: 'set', target: 'opacity', amount: 0.5 }
  ];
  const variables = { opacity: 0.1 };
  runTickActions(compileTickActions(flow, [{ name: 'opacity', type: 'Float' }]).actions, 3, variables);
  assert.equal(variables.opacity, 0.5);
});

test('linked expressions, locals, loops, else-if and end share one execution graph', () => {
  const flow = [
    { id: 'entry', kind: 'entry', next: 'acc' },
    { id: 'acc', kind: 'local', localName: 'acc', valueType: 'Int', expressions: { value: '0' }, next: 'range' },
    { id: 'range', kind: 'for', localName: 'i', expressions: { start: '1', end: '6' }, body: 'skip', next: 'foreach' },
    { id: 'skip', kind: 'branch', expressions: { condition: 'i == 2' }, next: 'continue', otherwise: 'limit' },
    { id: 'continue', kind: 'continue' },
    { id: 'limit', kind: 'branch', expressions: { condition: 'i > 4' }, next: 'break', otherwise: 'rangeAdd' },
    { id: 'break', kind: 'break' },
    { id: 'rangeAdd', kind: 'add', target: 'acc', inputs: { value: 'nestedIf' } },
    { id: 'nestedIf', kind: 'value', valueType: 'Int', expressions: { value: 'if (i > 1) if (i == 3) i else 4 else 1' } },
    { id: 'foreach', kind: 'foreach', localName: 'item', expressions: { collection: 'listOf(3, 4)' }, body: 'listAdd', next: 'while' },
    { id: 'listAdd', kind: 'add', target: 'acc', expressions: { value: 'item' } },
    { id: 'while', kind: 'while', expressions: { condition: 'acc < 17' }, body: 'inc', next: 'result' },
    { id: 'inc', kind: 'add', target: 'acc', amount: 1 },
    { id: 'result', kind: 'set', target: 'result', expressions: { value: 'acc' }, next: 'if' },
    { id: 'if', kind: 'branch', expressions: { condition: 'tick == 0' }, next: 'end', otherwise: 'elseIf' },
    { id: 'elseIf', kind: 'branch', expressions: { condition: 'tick == 1 && (acc > 16 || acc + 2 == 20)' }, next: 'bonus' },
    { id: 'end', kind: 'end', next: 'bonus' },
    { id: 'bonus', kind: 'add', target: 'result', amount: 10 }
  ];
  const program = compileTickActions(JSON.parse(JSON.stringify(flow)), [{ name: 'result', type: 'Int' }]);
  assert.deepEqual(program.errors, []);
  assert.deepEqual(program.scopes.nestedIf.map(item => item.name), ['tick', 'result', 'acc', 'i']);
  assert.deepEqual(program.scopes.listAdd.map(item => item.name), ['tick', 'result', 'acc', 'item']);
  assert.deepEqual(program.scopes.result.map(item => item.name), ['tick', 'result', 'acc']);
  const vars = { result: 0 };
  for (const [tick, result] of [17, 27, 17].entries()) {
    runTickActions(program.actions, tick, vars);
    assert.deepEqual(vars, { result });
  }
  const kotlin = emitTickActions(program.actions, 'tick', name => name).join('\n');
  assert.match(kotlin, /for \(visualLocal\d+ in \(1\)\.\.\(6\) step \(1\)\.coerceAtLeast\(1\)\)/);
  assert.match(kotlin, /for \(visualLocal\d+ in listOf<Int>\(3, 4\)\)/);
  assert.match(kotlin, /continue@visualLoop.*/);
  assert.match(kotlin, /break@visualLoop.*/);
  assert.match(kotlin, /break@visualFlow/);
  assert.match(kotlin, /while \(visualFlowBudget > 0/);
});

test('scope joins remove values declared on a single path and report input cycles', () => {
  const graph = [
    { id: 'entry', kind: 'entry', next: 'branch' },
    { id: 'branch', kind: 'branch', next: 'local', otherwise: 'join' },
    { id: 'local', kind: 'local', localName: 'onlyTrue', valueType: 'Int', expressions: { value: '3' }, next: 'join' },
    { id: 'join', kind: 'set', target: 'n', inputs: { value: 'val' } },
    { id: 'val', kind: 'value', valueType: 'Int', expressions: { value: 'onlyTrue' } }
  ];
  const variables = [{ name: 'n', type: 'Int' }];
  const program = compileTickActions(graph, variables);
  assert.match(program.errors.join('\n'), /没有可用变量 onlyTrue/);
  assert.deepEqual(program.scopes.join.map(item => item.name), ['tick', 'n']);
  graph[4].inputs = { value: 'val' };
  assert.match(compileTickActions(graph, variables).errors.join('\n'), /参数连线不能形成环/);
});

test('end inside a loop exits the whole tick and a non-terminating loop is bounded', () => {
  const graph = [
    { id: 'entry', kind: 'entry', next: 'while' },
    { id: 'while', kind: 'while', expressions: { condition: 'true' }, body: 'add', next: 'after' },
    { id: 'add', kind: 'add', target: 'n', amount: 1, next: 'end' },
    { id: 'end', kind: 'end' },
    { id: 'after', kind: 'set', target: 'n', amount: 5000 }
  ];
  const variables = [{ name: 'n', type: 'Int' }];
  const bounded = { n: 0 };
  runTickActions(compileTickActions(graph, variables).actions, 0, bounded);
  assert.deepEqual(bounded, { n: 1 });
  graph[2].next = '';
  runTickActions(compileTickActions(graph, variables).actions, 0, bounded);
  assert.deepEqual(bounded, { n: 2048 });
  graph[1].body = 'after';
  assert.match(compileTickActions(graph, variables).errors.join('\n'), /循环体不能直接连接到循环外部/);
});
