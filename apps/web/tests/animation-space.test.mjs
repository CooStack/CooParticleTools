import test from 'node:test';
import assert from 'node:assert/strict';
import { createDisplayProject, createAction, createNode } from '../src/modules/display/scene.ts';
import { newClip, compileScore, vector } from '../src/modules/animation/score.js';
import { sampleSpaces } from '../src/modules/animation/space.ts';
import { createPlayback } from '../src/modules/animation/playback.js';
import { displayMotion } from '../src/modules/animation/display-motion.ts';
import { assetCatalog } from '../src/modules/animation/assets.js';
import { createProjectPayload } from '../src/modules/projects/project-types.js';

function scene() {
  const project = createProjectPayload('animation', 'Switch');
  const source = createDisplayProject('Weapon');
  const asset = { id: 'weapon', name: 'Weapon', type: 'display', ref: 'Weapon.cpd' };
  const group = createNode('group', 'Ring');
  const item = createNode('item', 'Sword', group.id);
  const tip = createNode('anchor', 'Tip', item.id);
  item.position.x = 2;
  tip.position.y = 1;
  source.nodes.push(group, item, tip);
  const action = createAction('rise', 10);
  action.tracks.push({ nodeId: group.id, property: 'position', keys: [
    { tick: 0, value: vector(), interpolation: 'linear' },
    { tick: 10, value: vector(0, 10), interpolation: 'linear' }
  ] });
  source.actions.push(action);
  const a = { ...newClip(asset), id: 'a', name: 'A', actionId: action.id, end: 90 };
  const b = { ...newClip(asset), id: 'b', name: 'B', end: 90 };
  project.clips.push(b, a);
  project.assets.push(asset);
  const sources = new Map([[asset.id, source]]);
  return { project, source, tip, group, item, a, b, sources, compile: () => compileScore(project, sources) };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

test('catalog keeps display alongside existing animation assets', async () => {
  const records = ['display', 'animation', 'generator', 'composition'].map(tool => ({ tool, id: tool, name: tool }));
  const rows = await assetCatalog(null, { list: async () => records });
  assert.deepEqual(rows.map(r => r.type), ['display', 'generator', 'composition']);
});

test('action clock, per-instance edits and override ranges survive save/reopen without mutating source', () => {
  const { project, source, item, a, sources } = scene();
  a.actions = [{ tick: 10, actionId: a.actionId }];
  a.members = { [item.id]: { overrides: [{ tick: 12, until: 13, values: { resource: 'minecraft:apple' } }] } };
  const saved = JSON.parse(JSON.stringify(project));
  const player = createPlayback(saved, compileScore(saved, sources));
  const items = time => player.seek(time).displays.filter(n => n.kind === 'item');
  assert.deepEqual(items(12).map(n => [n.clipId, n.worldPosition.y, n.resource]), [['b', 0, item.resource], ['a', 2, 'minecraft:apple']]);
  assert.equal(items(13)[1].resource, 'minecraft:apple');
  assert.equal(items(14)[1].resource, 'minecraft:diamond_sword');
  assert.equal(source.nodes[1].resource, 'minecraft:diamond_sword');
});

test('cached subframes keep their action clock, follow animated anchors and do not bridge cuts', () => {
  const { a, b, item, tip, source, project, compile } = scene();
  source.actions[0].loop = true;
  a.actions = [{ tick: 12, actionId: a.actionId }, { tick: 15, actionId: '' }];
  a.members = { [item.id]: { overrides: [{ tick: 12, until: 12, values: { position: vector(7) } }] } };
  b.bindings = [{ tick: 0, target: a.id, nodeId: tip.id }];
  const player = createPlayback(project, compile());
  const subframe = tick => {
    const { motionEntries } = player.seek(tick);
    const poses = {};
    displayMotion(motionEntries, [], vector())(.5, (clip, node) => {
      if (node.id === item.id) poses[clip] = node.modelMatrix.slice(12, 15);
    });
    return poses;
  };
  assert.deepEqual(subframe(10), { a: [2, 9.5, 0], b: [4, 10.5, 0] });
  assert.deepEqual(subframe(12).a, [2, 1.5, 0]);
  assert.deepEqual(subframe(13).a, [7, .5, 0]);
  assert.deepEqual(subframe(15).a, [2, 2.5, 0]);
  assert.deepEqual(player.seek(15).displays.find(n => n.clipId === a.id && n.id === item.id).worldPosition, vector(2));
  assert.deepEqual(subframe(10).b, [4, 10.5, 0]);
});

test('emitted displays use their own action age and both committed birth coordinates', () => {
  const { source, item } = scene();
  const birth = { clipId: 'emitter', displayKey: 'first', displayTick: 4, ...vector(10), prevX: 2, prevY: 0, prevZ: 0,
    displayEmission: { action: source.actions[0].id, asset: { project: source }, rotation: vector(), scale: vector(1, 1, 1) } };
  const sample = displayMotion(undefined, [birth, { ...birth, displayKey: 'second', displayTick: 2 }], vector());
  const poses = {};
  sample(.25, (clip, node) => {
    if (node.id.endsWith(`:${item.id}`)) poses[`${clip}:${node.id.split(':')[0]}`] = node.modelMatrix.slice(12, 15);
  });
  assert.deepEqual(poses, { 'emitter:first': [6, 3.25, 0], 'emitter:second': [6, 1.25, 0] });
  assert.equal(birth.displayTick, 4);
});

test('follower before target in score samples animated anchor and respects target lifetime', () => {
  const { a, b, tip, compile } = scene();
  a.start = 3; a.end = 9;
  b.position.x = 1;
  b.bindings = [{ tick: 0, target: a.id, nodeId: tip.id }];
  const score = compile();
  assert.deepEqual(score.errors, []);
  const at = t => sampleSpaces(score.entries, t).get(b.id)?.position;
  assert.equal(at(2), undefined);
  assert.deepEqual(at(5), vector(3, 3));
  assert.deepEqual(at(9), at(8));
  b.bindings[0].stopWithTarget = true;
  assert.equal(at(9), undefined);
  b.bindings[0].tick = 4; b.bindings[0].sample = true;
  assert.deepEqual(at(7), at(4));
  assert.equal(sampleSpaces(score.entries, 7, e => e.clip.id !== a.id).has(b.id), false);
  b.bindings[0].tick = 0;
  assert.equal(at(2), undefined);
  assert.deepEqual(at(6), at(3));
});

test('member switching to target-local space retains its local scale and rotation', () => {
  const { a, b, item, compile } = scene();
  item.scale.x = 3;
  item.rotation.y = 90;
  b.position.x = 9;
  a.members = { [item.id]: { bindings: [{ tick: 4, target: b.id }] } };
  const nodes = sampleSpaces(compile().entries, 6).get(a.id).nodes;
  const moved = nodes.find(n => n.id === item.id);
  near(moved.worldMatrix[2], -3);
  assert.deepEqual(moved.worldPosition, vector(11));
});

test('orbit in a moving anchor space can independently inherit rotation, scale or a world offset', () => {
  const { group, a, b, compile } = scene();
  group.rotation.z = 90; group.scale.x = 2;
  b.bindings = [{ tick: 0, target: a.id, nodeId: group.id }];
  b.orbit = { axis: vector(0, 1), radius: 3, startAngle: 0, endAngle: 360, height: 4 };
  const entries = compile().entries;
  const at = t => sampleSpaces(entries, t).get(b.id).position;
  near(at(0).y, 6);
  near(at(10).z, 3); near(at(10).x, -1); near(at(10).y, 10);
  b.bindings[0].inheritScale = false;
  near(at(0).y, 3);
  b.bindings[0].worldOffset = true;
  near(at(0).x, 3); near(at(0).y, 0);
});

test('detaching one member freezes its pose and drives descendants, including on replay from a later tick', () => {
  const { a, b, tip, item, project, compile } = scene();
  a.orbit = { axis: vector(0, 1), radius: 3, startAngle: 0, endAngle: 360, facing: 'movement' };
  a.pathEnd = 80;
  const before = sampleSpaces(compile().entries, 40).get(a.id).nodes[1];
  const prior = sampleSpaces(compile().entries, 39).get(a.id).nodes[1];
  a.members = { [item.id]: { bindings: [{ tick: 40, target: '', keepWorld: true }], keys: [{ tick: 60, position: vector(8, 20) }] } };
  b.bindings = [{ tick: 0, target: a.id, nodeId: tip.id }];
  const score = compile();
  assert.deepEqual(score.errors, []);
  const sim = createPlayback(project, score);
  const sword = frame => frame.displays.find(n => n.id === item.id && n.clipId === a.id);
  assert.deepEqual(sword(sim.seek(39)).worldPosition, prior.worldPosition);
  sword(sim.seek(40)).worldMatrix.forEach((value,i) => near(value, before.worldMatrix[i]));
  const mid = sim.seek(50);
  near(sword(mid).worldPosition.x, (before.worldPosition.x + 8) / 2);
  near(mid.instances.find(row => row.id === b.id).position.y, 16);
  near(sword(sim.seek(60)).worldPosition.x, 8);
  assert.deepEqual(createPlayback(project, score).seek(50), mid);
  const back = createPlayback(project, score);
  back.seek(65);
  assert.deepEqual(back.seek(50), mid);
});

test('overlapping binding loops show the chain; sequential dependencies and missing targets are distinct', () => {
  const { a, b, compile } = scene();
  a.bindings = [{ tick: 0, target: b.id }, { tick: 20, target: '' }];
  b.bindings = [{ tick: 20, target: a.id }];
  assert.deepEqual(compile().errors, []);
  b.bindings[0].tick = 19;
  assert.match(compile().errors.join(), /循环.*b.*a.*b/);
  b.bindings[0].target = 'deleted';
  assert.match(compile().errors.join(), /目标不存在 deleted/);
  b.bindings[0] = { tick: 20, target: a.id, nodeId: 'removed' };
  assert.match(compile().errors.join(), /挂点不存在 removed/);
});

test('an emitter with an absent target does not catch up a missed burst', () => {
  const { a, b, project, sources, compile } = scene();
  const emitter = createProjectPayload('generator', 'Burst');
  emitter.rootLifecycle.mode = 'once';
  project.assets.push({ id: 'burst', type: 'generator', name: 'Burst' });
  sources.set('burst', emitter);
  a.start = 4;
  b.asset = 'burst';
  b.bindings = [{ tick: 0, target: a.id }];
  const player = createPlayback(project, compile());
  assert.equal(player.seek(3).instances.length, 0);
  assert.equal(player.seek(4).instances.find(i => i.id === b.id).active, true);
  assert.equal(player.seek(5).points.length, 0);
  b.bindings = [];
  assert.ok(createPlayback(project, compile()).seek(0).points.length > 0);
});

test('ordinary CPU and GPU emitters move only new births, even with a stale particle-follow flag', () => {
  const { a, b, tip, project, sources, compile } = scene();
  const emitter = createProjectPayload('generator', 'Trail');
  const card = emitter.emitters[0];
  Object.assign(card.particle, { countMin: 1, countMax: 1, lifeMin: 20, lifeMax: 20,
    velocity: vector(1, 0, 0), velocityRandom: vector(), speedMin: .25, speedMax: .25 });
  project.assets.push({ id: 'trail', type: 'generator', name: 'Trail' });
  sources.set('trail', emitter);
  b.asset = 'trail';
  b.bindings = [{ tick: 0, target: a.id, nodeId: tip.id, keepWorld: true }];
  for (const gpu of [false, true]) {
    card.useGPU = gpu;
    for (const stale of [false, true]) {
      if (stale) b.followParticles = true;
      else delete b.followParticles;
      const player = createPlayback(project, compile());
      const frame = player.seek(5);
      near(frame.instances.find(i => i.id === b.id).position.y, 5);
      assert.equal(frame.points.length, 6);
      for (const p of frame.points) {
        const birth = 6 - p.age;
        near(p.y, birth); near(p.prevY, birth);
        near(p.x, .25 * p.age); near(p.prevX, .25 * (p.age - 1));
      }
      assert.deepEqual(player.seek(2), createPlayback(project, compile()).seek(2));
      assert.equal(b.followParticles, stale ? true : undefined);
    }
  }
});

test('emitter interpolation stays in world space throughout follow, seek, detach and particle release', () => {
  const { a, b, project, sources, compile } = scene();
  const emitter = createProjectPayload('generator', 'Ring');
  emitter.sharedGpuSpace.enabled = true;
  emitter.rootLifecycle.mode = 'once';
  const card = emitter.emitters[0];
  card.emitter.offset = vector(1, 2, 3);
  Object.assign(card.particle, { countMin: 1, countMax: 1, lifeMin: 40, lifeMax: 40,
    velocity: vector(0, 1, 0), velocityRandom: vector(), speedMin: .25, speedMax: .25 });
  project.assets.push({ id: 'ring', type: 'generator', name: 'Ring' });
  sources.set('ring', emitter);
  a.localPath = { anchors: [
    { point: vector(), incoming: vector(), outgoing: vector(4, 0, -2) },
    { point: vector(12, 0, -6), incoming: vector(-4, 0, 2), outgoing: vector() }
  ] };
  a.pathEnd = 12;
  Object.assign(b, { asset: 'ring', followParticles: true, end: 14, position: vector(3, 1, 2),
    bindings: [{ tick: 0, target: a.id, keepWorld: true }, { tick: 9, target: '', keepWorld: true }] });
  const score = compile();
  assert.deepEqual(score.errors, []);
  const player = createPlayback(project, score);
  const point = tick => player.seek(tick).points[0];
  const first = point(0);
  assert.deepEqual([first.prevX, first.prevY, first.prevZ], [4, 3, 5]);
  for (let tick = 1; tick <= 16; tick++) {
    const prev = point(tick - 1), next = point(tick);
    near(next.prevX, prev.x); near(next.prevY, prev.y); near(next.prevZ, prev.z);
    near(next.x, 4 + Math.min(9, tick));
    near(next.y - prev.y, .25);
    near(next.z, 5 - .5 * Math.min(9, tick));
  }
  const direct = createPlayback(project, score);
  assert.deepEqual(direct.seek(11), player.seek(11));
  assert.deepEqual(direct.seek(6), player.seek(6));
  b.followParticles = false;
  const free = createPlayback(project, compile()).seek(6).points[0];
  near(free.prevX, first.x); near(free.x, first.x);
});

test('composition root follows an animated tip and an unbound display can follow that composition', () => {
  const { a, b, tip, project, sources, compile } = scene();
  project.assets.push({ id: 'glow', type: 'composition', name: 'Glow' });
  sources.set('glow', {});
  b.asset = 'glow';
  b.bindings = [{tick:0, target:a.id, nodeId:tip.id}, {tick:6, target:'', keepWorld:true}];
  a.bindings = [{tick:7, target:b.id}];
  const score = compile();
  assert.deepEqual(score.errors, []);
  const player = createPlayback(project, score, () => () => ({ variables:{}, points:[{...vector(), pointIndex:0, size:1}] }));
  near(player.seek(5).points[0].y, 6);
  near(player.seek(6).points[0].y, 7);
  near(player.seek(8).points[0].y, 7);
  near(player.seek(8).instances.find(i => i.id === a.id).position.y, 7);
});
