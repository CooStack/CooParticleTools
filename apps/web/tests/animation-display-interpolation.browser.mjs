import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createProjectPayload } from '../src/modules/projects/project-types.js';
import { createAction, createDisplayProject, createNode, evaluateScene } from '../src/modules/display/scene.ts';
import { newClip, newPath, vector } from '../src/modules/animation/score.js';
import { normalizeGeneratorProject } from '../src/modules/generator/defaults.js';

const source = createDisplayProject('Pair');
const item = createNode('item'), block = createNode('block');
block.position.y = 2;
source.nodes.push(item, block);
const spin = createAction('Spin', 4);
const group = createNode('group');
item.parentId = group.id;
source.nodes.unshift(group);
const track = (node, property, from, to, interpolation = 'linear') => ({ nodeId: node.id, property, keys: [
  { tick: 0, value: from, interpolation: 'linear' },
  { tick: 4, value: to, interpolation, ...(interpolation === 'bezier' && { handles: [.42, 0, 1, 1] }) }
] });
spin.tracks.push(
  track(group, 'rotation', vector(), vector(0, 0, 1440)),
  track(group, 'scale', vector(1, 1, 1), vector(3, 2, 1)),
  track(item, 'position', vector(1), vector(5), 'bezier'),
  track(item, 'pivot', vector(), vector(0, 2)),
  track(item, 'modelRotation', vector(), vector(0, 180)),
  track(block, 'position', vector(0, 2), vector(0, 9), 'hold')
);
source.actions.push(spin);
const project = createProjectPayload('animation', 'Motion');
const asset = { id: 'pair', name: 'Pair', type: 'display', ref: 'source' };
const path = newPath('Travel');
path.anchors[0].outgoing = vector(2, 1, -1);
path.anchors[1].incoming = vector(-2, -1, 1);
path.anchors[1].point = vector(6, 3, -3);
project.assets = [asset];
project.paths = [path];
project.branches = [{ id: 'main', name: 'Main', parent: '', after: '', delay: 0 }];
project.clips = [
  { ...newClip(asset), id: 'moving', branch: 'main', path: path.id, pathEnd: 6,
    members: { [block.id]: { bindings: [{ tick: 1, target: '', keepWorld: true }] } } },
  { ...newClip(asset), id: 'still', branch: 'main', position: vector(-2) },
  { ...newClip(asset), id: 'spin', branch: 'main', actionId: spin.id },
  { ...newClip(asset), id: 'ride', branch: 'main', actionId: spin.id, path: path.id, pathEnd: 6 }
];

// The first two ticks have no particles. Then mix two display births with particle draws.
const generator = normalizeGeneratorProject({});
const card = generator.emitters[0];
card.emission.endTick = 1;
Object.assign(card.particle, { countMin: 1, countMax: 1, lifeMin: 3, lifeMax: 3,
  speedMin: 1, speedMax: 1, velocity: vector(1), velocityRandom: vector() });
Object.assign(card.displayEmission, { enabled: true,
  asset: { path: 'effects/Pair.cpd', className: 'Pair', packageName: 'effects', project: source } });
generator.emitters.push(normalizeGeneratorProject({}).emitters[0]);
const emitter = { id: 'emitter', name: 'Emitter', type: 'generator', ref: 'generator' };
project.assets.push(emitter);
project.clips.push({ ...newClip(emitter), id: 'emit', branch: 'main', start: 3 });

const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  browser = await runtime('playwright').chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install();
  await page.route(url => url.pathname.startsWith('/api/projects'), route => route.abort());
  await page.addInitScript(records => localStorage.setItem('blogs_local_projects_v1', JSON.stringify(records)), [
    { id: 'source', tool: 'display', name: source.projectName, payload: source },
    { id: 'generator', tool: 'generator', name: emitter.name, payload: generator },
    { id: 'anim', tool: 'animation', name: project.projectName, payload: project }
  ]);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/animation?projectId=anim`);
  await page.waitForFunction(() => {
    const ctx = document.querySelector('.stage canvas')?.__vueParentComponent.setupState.threePreview?.getInteractionContext();
    return ctx?.scene.getObjectByName('display-layer')?.children.filter(node => node.children.length).length === 8;
  });
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
  const click = name => page.getByRole('button', { name, exact: true }).dispatchEvent('click');
  const sample = async ms => {
    await page.clock.runFor(ms);
    return page.locator('.stage canvas').evaluate((canvas, [item, block]) => {
      const { scene } = canvas.__vueParentComponent.setupState.threePreview.getInteractionContext();
      const nodes = scene.getObjectByName('display-layer').children;
      const matrix = (clip, id) => nodes.find(n => n.userData.clipId === clip && n.userData.displayId === id).matrixWorld.elements;
      const at = (clip, id) => matrix(clip, id).slice(12, 15);
      const emitted = nodes.filter(n => n.userData.clipId === 'emit' && n.userData.displayId.endsWith(`:${item}`))
        .map(n => n.matrixWorld.elements[12]).sort((a, b) => a - b);
      let alpha;
      scene.traverse(n => { if (n.material?.uniforms?.uLerpAlpha) alpha = n.material.uniforms.uLerpAlpha.value; });
      return { item: at('moving', item), block: at('moving', block), still: at('still', item), emitted, alpha,
        spin: matrix('spin', item), ride: matrix('ride', item), held: at('spin', block) };
    }, [item.id, block.id]);
  };
  await click('播放');
  const frames = [await sample(68)];
  for (let i = 1; i < 6; i++) frames.push(await sample(16));
  const xs = frames.map(f => f.item[0]);
  const checkAction = (frame, time = frame.item[0]) => {
    const [, y, z] = frame.item;
    const expected = evaluateScene(source, time, spin.id).find(n => n.id === item.id).modelMatrix;
    for (const [i, value] of expected.entries()) {
      assert.ok(Math.abs(frame.spin[i] - value) < 1e-6, `spin t=${time} matrix[${i}]: ${frame.spin[i]} != ${value}`);
      assert.ok(Math.abs(frame.ride[i] - value - ([time, y, z][i - 12] ?? 0)) < 1e-6, `ride t=${time} matrix[${i}]`);
    }
    assert.deepEqual(frame.held, [0, time < 4 ? 2 : 9, 0]);
  };
  assert.ok(xs.filter(x => x > .001 && x < .999).length >= 2, `missing subframes: ${xs}`);
  assert.ok(xs.some(x => x > 1.001 && x < 1.999), `second tick: ${xs}`);
  for (const [i, frame] of frames.entries()) {
    const [x, y, z] = frame.item;
    if (i) assert.ok(x > xs[i - 1], `non-monotonic motion: ${xs}`);
    assert.ok(Math.abs(y - x / 2) < 1e-6 && Math.abs(z + y) < 1e-6);
    assert.ok(Math.abs(frame.block[0] - Math.min(x, 1)) < 1e-6, 'detached block must stay behind');
    assert.deepEqual(frame.still, [-2, 0, 0]);
    checkAction(frame);
    assert.equal(frame.alpha, undefined);
  }
  const assertTick = async tick => {
    const frame = await sample(32);
    const [x, y, z] = frame.item;
    checkAction(frame, tick);
    assert.ok(Math.abs(x - tick) < 1e-6 && Math.abs(y - tick / 2) < 1e-6 && Math.abs(z + y) < 1e-6);
  };
  await click('暂停');
  await assertTick(2);
  await click('上一 tick');
  await assertTick(1);
  await click('下一 tick');
  await assertTick(2);
  await click('重播');
  await assertTick(0);
  const replay = await sample(58);
  assert.ok(replay.item[0] > 0 && replay.item[0] < 1);
  const mixed = await sample(150);
  assert.ok(mixed.alpha > 0 && mixed.alpha < 1, JSON.stringify(mixed));
  assert.ok(Math.abs(mixed.item[0] - (3 + mixed.alpha)) < 1e-6);
  checkAction(mixed);
  assert.equal(mixed.emitted.length, 2);
  assert.equal(mixed.emitted[0], 0);
  assert.ok(Math.abs(mixed.emitted[1] - mixed.alpha) < 1e-6);
  await click('暂停');
  await assertTick(4);
  assert.deepEqual(errors, []);
  console.log('Display world X every 16 ms:', xs, 'Action matrix[0]:', frames.map(f => f.spin[0]), 'Mixed alpha:', mixed.alpha);
} finally {
  await browser?.close();
  await server.close();
}
