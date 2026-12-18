import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4 } from 'three';
import { createNodeByKind } from '../src/modules/pointsbuilder/defaults.js';
import {
  createDisplayProject, normalizeDisplayProject, createNode, createAction, createArray,
  copySubtree, reparentNode, removeNode, detachMember, evaluateScene, staggerOffsets,
  actionDuration, arrayPoints
} from '../src/modules/display/scene.ts';

const v = (x = 0, y = 0, z = 0) => ({ x, y, z });
const key = (tick, value, interpolation = 'linear') => ({ tick, value, interpolation });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} ≠ ${b}`);
function scene(count) {
  const project = createDisplayProject('Formation');
  const item = createNode('item');
  if (count) {
    item.array = createArray();
    item.array.builder.state.root.children[0].params.count = count;
  }
  project.nodes.push(item);
  const action = createAction('rise', 10);
  project.actions.push(action);
  return { project, item, action };
}

test('D1 hierarchy, pivot and root placement preserve anchor and sibling isolation', () => {
  const { project, item } = scene();
  const group = createNode('group');
  const anchor = createNode('anchor', 'tip', item.id);
  const sibling = createNode('block', 'beacon', group.id);
  project.nodes.push(group, anchor, sibling);
  reparentNode(project, item.id, group.id);
  assert.throws(() => reparentNode(project, group.id, anchor.id), /子树/);
  group.rotation.y = 90;
  item.position.x = 2;
  item.scale.y = 2;
  item.pivot.y = 1;
  item.modelRotation.y = 90;
  anchor.position.y = 3;
  anchor.name = 'renamed';
  const rootMatrix = new Matrix4().makeTranslation(1, 0, 0).toArray();
  const nodes = evaluateScene(project, 0, null, { rootMatrix });
  const tip = nodes.find(n => n.id === anchor.id);
  near(tip.worldPosition.x, 1);
  near(tip.worldPosition.y, 5);
  near(tip.worldPosition.z, -2);
  assert.deepEqual(nodes.find(n => n.id === sibling.id).worldPosition, v(1));
  assert.notDeepEqual(nodes[1].worldMatrix, nodes[1].modelMatrix);
});

test('D1 copying and deleting a subtree remap internal targets and tracks only', () => {
  const { project, item, action } = scene();
  const group = createNode('group');
  const target = createNode('anchor', 'goal', group.id);
  project.nodes.push(group, target);
  item.parentId = group.id;
  item.targetId = target.id;
  action.tracks.push({ nodeId: item.id, property: 'visible', keys: [key(1, false)] });
  const copy = copySubtree(project, group.id);
  const child = project.nodes.find(n => n.parentId === copy.id && n.kind === 'item');
  assert.notEqual(child.targetId, target.id);
  assert.equal(action.tracks[1].nodeId, child.id);
  assert.throws(() => removeNode(project, target.id), /引用/);
  removeNode(project, group.id);
  assert.equal(project.nodes.length, 3);
  assert.equal(action.tracks.length, 1);
  assert.equal(action.tracks[0].nodeId, child.id);
});

test('D2 continuous turns, shortest pose, discrete switches, curve and scene reload', () => {
  const { project, item, action } = scene();
  const track = { nodeId: item.id, property: 'rotation', keys: [key(10, v(0, 1080)), key(0, v())] };
  action.tracks.push(track,
    { nodeId: item.id, property: 'resource', keys: [key(5, 'minecraft:apple')] },
    { nodeId: item.id, property: 'state', keys: [key(5, { axis: 'y' })] },
    { nodeId: item.id, property: 'visible', keys: [key(6, false)] },
    { nodeId: item.id, property: 'scale', keys: [key(0, v()), { ...key(10, v(1), 'bezier'), handles: [0.3, 0, 0.7, 0] }] });
  const at = tick => evaluateScene(project, tick, action.id)[0];
  assert.equal(at(5).rotation.y, 540);
  assert.equal(at(4).resource, item.resource);
  assert.equal(at(5).resource, 'minecraft:apple');
  assert.deepEqual(at(5).state, { axis: 'y' });
  assert.equal(at(6).visible, false);
  near(at(5).scale.x, 0.125);
  assert.deepEqual(evaluateScene(normalizeDisplayProject(project), 5, action.id)[0], at(5));
  track.shortest = true;
  near(at(5).rotation.y, 0);
  action.loop = true;
  assert.deepEqual(at(21), at(1));
  assert.equal(evaluateScene(project, 7)[0].rotation.y, 0);
});

test('D2 seek to a stationary frame retains travel direction, look-at and billboard face target', () => {
  const { project, item, action } = scene();
  item.facing = 'movement';
  action.tracks.push({ nodeId: item.id, property: 'position', keys: [key(0, v()), key(3, v(3))] });
  near(evaluateScene(project, 500, action.id)[0].worldMatrix[8], 1);
  near(evaluateScene(project, 0, action.id)[0].worldMatrix[10], 1);
  item.facing = 'billboard';
  near(evaluateScene(project, 0, null, { camera: v(-4) })[0].worldMatrix[8], -1);
  const target = createNode('anchor');
  target.position.y = 5;
  project.nodes.push(target);
  item.facing = 'lookAt';
  item.targetId = target.id;
  near(evaluateScene(project, 0)[0].worldMatrix[9], 1);
  target.facing = 'lookAt';
  target.targetId = item.id;
  assert.throws(() => evaluateScene(project, 0), /循环/);
});

test('D3 PointsBuilder sequence retains sparse edits on shrink, restore, hide and detach', () => {
  const { project, item } = scene(24);
  const array = item.array;
  const params = array.builder.state.root.children[0].params;
  array.overrides[4] = { resource: 'minecraft:netherite_sword', scale: v(2, 2, 2) };
  array.overrides[1] = { visible: false };
  const member = () => evaluateScene(project, 0).find(n => n.id === `${item.id}#4`);
  assert.equal(member().scale.x, 2);
  item.rotation.y = 40;
  delete array.overrides[4].scale;
  params.count = 4;
  assert.equal(member(), undefined);
  params.count = 24;
  const restored = member();
  assert.equal(restored.scale.x, 1);
  assert.equal(restored.resource, 'minecraft:netherite_sword');
  assert.equal(restored.rotation.y, 40);
  const copy = detachMember(project, item.id, 4);
  const nodes = evaluateScene(project, 0);
  assert.equal(nodes.length, 24);
  assert.equal(member(), undefined);
  assert.deepEqual(nodes.find(n => n.id === copy.id).worldPosition, restored.worldPosition);
  array.builder.state.root.children = [];
  assert.equal(evaluateScene(project, 0).length, 1);
  array.builder.state.root.children.push(createNodeByKind('add_ball_surface'));
  assert.ok(arrayPoints(array).some(p => p.y !== 0));
});

test('D3 nested member detachment keeps just its own anchor track and inner generated index', () => {
  const { project, item, action } = scene(3);
  const icon = createNode('block', 'icon', item.id);
  icon.array = createArray();
  icon.array.builder.state.root.children[0].params.count = 2;
  const anchor = createNode('anchor', 'socket', icon.id);
  project.nodes.push(icon, anchor);
  action.tracks.push({ nodeId: `${anchor.id}#1#0`, property: 'position', keys: [key(0, v(0, 2))] },
    { nodeId: `${anchor.id}#2#0`, property: 'position', keys: [key(0, v(0, 8))] });
  const independent = detachMember(project, item.id, 1);
  const nested = project.nodes.find(n => n.parentId === independent.id);
  const copy = project.nodes.find(n => n.parentId === nested.id);
  const result = evaluateScene(project, 0, action.id);
  assert.equal(result.find(n => n.id === `${copy.id}#0`).worldPosition.y, 2);
  assert.equal(result.find(n => n.id === `${copy.id}#1`).worldPosition.y, 0);
  assert.equal(result.find(n => n.id === `${anchor.id}#2#0`).worldPosition.y, 8);
});

test('D4 duration, selected members, spatial order and reproducible random timing', () => {
  const { project, action, item } = scene(24);
  const { stagger } = item.array;
  stagger.order = 'forward';
  action.tracks.push({ nodeId: item.id, property: 'position', keys: [key(0, v()), key(10, v(0, 10))] });
  assert.equal(actionDuration(project, action), 56);
  assert.equal(evaluateScene(project, 51, action.id)[23].position.y, 5);
  stagger.mode = 'total';
  stagger.total = 70;
  item.array.builder.state.root.children[0].params.count = 40;
  assert.equal(actionDuration(project, action), 70);
  assert.deepEqual(staggerOffsets([v()], stagger, 10), [0]);
  assert.deepEqual(staggerOffsets([], stagger, 10), []);
  const points = [v(2), v(1), v(3)];
  assert.deepEqual(staggerOffsets(points, { ...stagger, order: 'far' }, 10), [30, 60, 0]);
  assert.deepEqual(staggerOffsets(points, { ...stagger, indices: [0, 2] }, 10), [0, 0, 60]);
  stagger.order = 'random';
  assert.deepEqual(staggerOffsets(points, stagger, 10), staggerOffsets(points, stagger, 10));
  stagger.total = 9;
  assert.throws(() => actionDuration(project, action), /不足/);
});

test('D2/D4 expressions, nested anchor addresses, member-specific tracks and instance overrides', () => {
  const { project, action, item } = scene(3);
  project.variables = { speed: 3 };
  const tip = createNode('anchor', 'tip', item.id);
  project.nodes.push(tip);
  action.tracks.push({ nodeId: item.id, property: 'rotation', keys: [], expressions: { y: 'age * speed + index' } },
    { nodeId: `${tip.id}#1`, property: 'position', keys: [key(0, v(0, 6))] });
  const nodes = evaluateScene(project, 2, action.id, { variables: { speed: 5 }, overrides: { [`${item.id}#0`]: { visible: false } } });
  assert.equal(nodes.find(n => n.id === `${tip.id}#0`).visible, false);
  assert.equal(nodes.find(n => n.id === `${item.id}#1`).rotation.y, 11);
  assert.equal(nodes.find(n => n.id === `${tip.id}#1`).worldPosition.y, 6);
  assert.equal(project.variables.speed, 3);
  action.tracks[0].expressions.y = 'invalidVariable';
  assert.throws(() => evaluateScene(project, 0, action.id), /rotation.y/);
});

test('reject malformed scene data before sampling', () => {
  const { project, item } = scene();
  item.parentId = item.id;
  assert.throws(() => normalizeDisplayProject(project), /循环/);
  item.parentId = null;
  item.scale.x = NaN;
  assert.throws(() => normalizeDisplayProject(project), /scale/);
  assert.throws(() => normalizeDisplayProject({ tool: 'display', schemaVersion: 100 }), /版本/);
});
