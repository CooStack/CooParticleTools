import assert from 'node:assert/strict';
import test from 'node:test';
import { createAction, createArray, createDisplayProject, createNode, evaluateScene, normalizeDisplayProject } from '../src/modules/display/scene.ts';
import { buildDisplayTree, displayAffectedCount, duplicateDisplayNodes, groupDisplayNodes, moveDisplayNodes,
  removeDisplayNodes, selectedDisplayRoots } from '../src/modules/display/tree.ts';

const v = (x = 0, y = 0, z = 0) => ({ x, y, z });

test('grouping siblings keeps their local and world placement, and an anchor moves its own descendants', () => {
  const project = createDisplayProject();
  const parent = createNode('group', '父组');
  parent.position = v(7);
  const item = createNode('item', '剑', parent.id);
  item.position = v(2);
  const block = createNode('block', '石头', parent.id);
  const anchor = createNode('anchor', '剑尖', item.id);
  project.nodes.push(parent, item, block, anchor);
  const world = () => evaluateScene(project, 0).find(node => node.id === anchor.id).worldPosition;
  assert.deepEqual(world(), v(9));
  assert.throws(() => groupDisplayNodes(project, [item.id, parent.id]), /至少两个/);
  const group = groupDisplayNodes(project, [block.id, item.id]);
  assert.deepEqual(project.nodes.filter(node => node.parentId === group).map(node => node.id), [item.id, block.id]);
  assert.deepEqual(world(), v(9));
  moveDisplayNodes(project, [block.id], { parentId: anchor.id });
  anchor.position = v(0, 3);
  assert.deepEqual(evaluateScene(project, 0).find(node => node.id === block.id).worldPosition, v(9, 3));
  assert.deepEqual(normalizeDisplayProject(project), project);
});

test('reorder and reparent preserve local fields, reject cyclic targets and protect indexed tracks', () => {
  const project = createDisplayProject();
  const a = createNode('group', 'A');
  const b = createNode('block', 'B', a.id);
  const c = createNode('item', 'C', a.id);
  const d = createNode('group', 'D');
  d.array = createArray();
  b.position = v(4, 5, 6);
  project.nodes.push(a, b, d, c);
  moveDisplayNodes(project, [c.id], { parentId: a.id, siblingId: b.id });
  assert.deepEqual(project.nodes.filter(node => node.parentId === a.id).map(node => node.name), ['C', 'B']);
  const same = project.nodes;
  moveDisplayNodes(project, [c.id], { parentId: a.id, siblingId: b.id });
  assert.equal(project.nodes, same);
  assert.throws(() => moveDisplayNodes(project, [a.id], { parentId: b.id }), /子树/);
  d.facing = 'lookAt';
  d.targetId = b.id;
  assert.throws(() => moveDisplayNodes(project, [b.id], { parentId: d.id }), /朝向/);
  delete d.targetId;
  d.facing = 'inherit';
  moveDisplayNodes(project, [b.id], { parentId: d.id });
  const action = createAction();
  action.tracks.push({ nodeId: `${b.id}#1`, property: 'visible', keys: [] });
  project.actions.push(action);
  assert.throws(() => moveDisplayNodes(project, [b.id], { parentId: null }), /成员序号/);
  assert.equal(b.parentId, d.id);
  assert.deepEqual(b.position, v(4, 5, 6));
});

test('selection counts include inherited instances once and distinguish a member from shared configuration', () => {
  const project = createDisplayProject();
  const array = createNode('group', '排列');
  array.array = createArray();
  array.array.builder.state.root.children[0].params.count = 5;
  array.array.excluded = [1];
  array.array.overrides[3] = { visible: false };
  const anchor = createNode('anchor', '挂点', array.id);
  const child = createNode('item', '子物品', anchor.id);
  project.nodes.push(array, anchor, child);
  const tree = buildDisplayTree(project.nodes, evaluateScene(project, 0));
  assert.equal(tree.count, 4);
  assert.deepEqual(tree.branches.get(array.id), [anchor.id, `${array.id}#0`, `${array.id}#2`, `${array.id}#3`, `${array.id}#4`]);
  assert.equal(tree.rows.get(`${anchor.id}#3`).inheritedHidden, true);
  assert.equal(tree.rows.get(`${child.id}#3`).path, '场景根 / 排列 [4] / 挂点 / 子物品');
  assert.equal(displayAffectedCount(tree, [array.id, `${child.id}#3`]), 4);
  assert.equal(displayAffectedCount(tree, [`${array.id}#3`, child.id]), 4);
  assert.equal(displayAffectedCount(tree, [`${array.id}#3`, `${child.id}#3`]), 1);
  assert.deepEqual(selectedDisplayRoots(project.nodes, [anchor.id, `${array.id}#3`]), [anchor]);
});

test('member tree commands never broaden into a subtree operation and batch copies remap selected targets', () => {
  const project = createDisplayProject();
  const group = createNode('group', '组');
  const item = createNode('item', '剑', group.id);
  item.array = createArray();
  const anchor = createNode('anchor', '目标');
  item.targetId = anchor.id;
  project.nodes.push(group, item, anchor);
  const action = createAction();
  action.tracks.push({ nodeId: `${item.id}#3`, property: 'visible', keys: [] });
  project.actions.push(action);
  const snapshot = JSON.stringify(project);
  assert.throws(() => duplicateDisplayNodes(project, [`${item.id}#3`]), /独立/);
  assert.throws(() => removeDisplayNodes(project, [group.id, `${item.id}#3`]), /共享/);
  assert.throws(() => removeDisplayNodes(project, [anchor.id]), /目标引用/);
  assert.equal(JSON.stringify(project), snapshot);
  const [groupCopy, anchorCopy] = duplicateDisplayNodes(project, [group.id, anchor.id]);
  const itemCopy = project.nodes.find(node => node.parentId === groupCopy);
  assert.equal(itemCopy.targetId, anchorCopy);
  assert.equal(action.tracks[1].nodeId, `${itemCopy.id}#3`);
  removeDisplayNodes(project, [anchor.id, group.id]);
  assert.deepEqual(project.nodes.map(node => node.id).sort(), [groupCopy, anchorCopy, itemCopy.id].sort());
  assert.deepEqual(action.tracks.map(track => track.nodeId), [`${itemCopy.id}#3`]);
});
