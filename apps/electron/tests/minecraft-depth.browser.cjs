const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { _electron } = runtime('playwright');
const { PNG } = runtime('pngjs');
const workspace = require('../src/particle-workspace');

const packageName = 'demo.depth';
const vec = (x = 0, y = x, z = x) => ({ x, y, z });
const node = (name, kind, resource, position, rotation = vec(), scale = vec(1)) => ({
  id: name, name, parentId: null, kind, resource: `minecraft:${resource}`, position, rotation, scale,
  visible: true, modelRotation: vec(), pivot: vec(), state: {}, facing: 'inherit',
});

async function setup(root) {
  const { createProjectPayload } = await import('../../web/src/modules/projects/project-types.js');
  const { normalizeGeneratorProject } = await import('../../web/src/modules/generator/defaults.js');
  await fs.mkdir(path.join(root, 'src/main/kotlin/demo/depth'), { recursive: true });
  await workspace.openWorkspace(root, { create: true });
  await workspace.bindModule(root, root, packageName);
  const create = (type, name, payload) => workspace.createWorkspaceProject(root, {
    type, name, modulePath: '', packageName, text: JSON.stringify(payload),
  });
  const ring = createProjectPayload('display', 'SwordRing', { packageName });
  for (let index = 0; index < 18; index++) {
    const angle = index * 2 * Math.PI / 18;
    ring.nodes.push(node(`Sword${index}`, 'item', 'diamond_sword', vec(2.1 * Math.cos(angle), 0, 2.1 * Math.sin(angle)),
      vec(-90, 0, 45 - angle * 180 / Math.PI), vec(1.5)));
  }
  ring.nodes.push(node('Overlapping Sword', 'item', 'diamond_sword', vec(2.05, .014, .04), vec(-90, 0, 90), vec(1.3)));
  ring.nodes.push(node('Center', 'item', 'diamond_sword', vec(0, .08, 0), vec(-90, 0, 0), vec(1.1)));
  const ringPath = await create('display', 'SwordRing', ring);
  const surfaces = createProjectPayload('display', 'Surfaces', { packageName });
  surfaces.nodes.push(
    node('Stone', 'block', 'stone', vec(-.8, 0, 0)),
    node('Glass', 'block', 'red_stained_glass', vec(.8, 0, 0)),
    { ...node('Glint', 'item', 'diamond_sword', vec(0, .9, 0), vec(), vec(1.3)), glint: true },
  );
  await create('display', 'Surfaces', surfaces);

  const ref = path.relative(root, ringPath).replaceAll('\\', '/');
  const animation = createProjectPayload('animation', 'SwordAnimation', { packageName });
  animation.branches = [{ id: 'main', name: '主分支', parent: '', after: '', delay: 0 }];
  animation.assets.push({ id: 'sword', name: 'SwordRing', type: 'display', ref });
  animation.clips.push({ id: 'swing', name: 'Swing', asset: 'sword', branch: 'main', start: 0, end: 20,
    autoStop: true, position: vec(), path: '', pathStart: 0, pathEnd: 20, writes: [] });
  await create('animation', 'SwordAnimation', animation);

  const emitter = createProjectPayload('generator', 'SwordEmitter', { packageName });
  const card = normalizeGeneratorProject({}).emitters[0];
  Object.assign(card.emission, { startTick: 0, endTick: 1 });
  Object.assign(card.particle, { countMin: 1, countMax: 1, lifeMin: 100, lifeMax: 100, speedMin: 0, speedMax: 0,
    velocity: vec(), velocityRandom: vec() });
  Object.assign(card.displayEmission, { enabled: true, asset: { path: ref, className: 'SwordRing', packageName, project: ring } });
  emitter.emitters = [card];
  await create('generator', 'SwordEmitter', emitter);
}

async function orbit(page, canvas, tilt) {
  const { x, y, width, height } = await canvas.boundingBox();
  const startX = x + width / 2;
  const startY = y + height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(startX, startY + height * tilt, { steps: 5 });
  await page.mouse.up({ button: 'middle' });
}

function installGridProbe() {
  // Removing just the grid draw gives a same-camera reference for texels which the grid must not change.
  // It also verifies actual GPU depth state without taking a dependency on the Three.js bundle layout.
  const prototype = WebGL2RenderingContext.prototype;
  const programs = new WeakMap();
  window.gridProbe = { hide: false, draws: 0, stable: 0, view: [], depthTest: false, depthWrite: false };
  for (const name of ['drawElements', 'drawArrays']) {
    const draw = prototype[name];
    prototype[name] = function (...args) {
      const program = this.getParameter(this.CURRENT_PROGRAM);
      if (program && !programs.has(program)) programs.set(program, this.getUniformLocation(program, 'uFineStep') && this.getUniformLocation(program, 'uInvView'));
      const uniform = programs.get(program);
      if (uniform) {
        const probe = window.gridProbe;
        const view = Array.from(this.getUniform(program, uniform));
        probe.stable = view.every((value, i) => Math.abs(value - probe.view[i]) < .000001) ? probe.stable + 1 : 0;
        probe.view = view;
        probe.draws++;
        probe.depthTest = this.isEnabled(this.DEPTH_TEST);
        probe.depthWrite = this.getParameter(this.DEPTH_WRITEMASK);
        probe.hiddenOnLastDraw = probe.hide;
        if (probe.hide) return;
      }
      return draw.apply(this, args);
    };
  }
}

const pixels = data => PNG.sync.read(data);
function swordPixel(data, index) {
  return data[index + 1] > data[index] + 25 && data[index + 2] > data[index] + 25;
}

function gridDifference(gridOn, gridOff) {
  const shown = pixels(gridOn).data;
  const { data: hidden, width, height } = pixels(gridOff);
  const stride = width * 4;
  // Sample flat texel interiors on the center sword, excluding antialiased edges and the distant ring.
  const counts = { blade: 0, changedBlade: 0, handle: 0, changedHandle: 0, changedOther: 0 };
  for (let i = 0; i < hidden.length; i += 4) {
    const [r, g, b] = hidden.subarray(i, i + 3);
    const changed = [0, 1, 2].some(k => Math.abs(shown[i + k] - hidden[i + k]) > 12);
    const y = Math.floor(i / stride) / height;
    const interior = y > .405 && y < .58 && [-4, 4, -stride, stride].every(offset =>
      hidden[i + offset] === r && hidden[i + offset + 1] === g && hidden[i + offset + 2] === b);
    if (interior && swordPixel(hidden, i) && g > 125) {
      counts.blade++;
      if (changed) counts.changedBlade++;
    } else if (interior && r > 55 && r > g + 15 && g > b + 11) {
      counts.handle++;
      if (changed) counts.changedHandle++;
    } else if (changed) counts.changedOther++;
  }
  return counts;
}

async function waitForSword(canvas) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const { data } = pixels(await canvas.screenshot());
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (swordPixel(data, i)) count++;
    if (count > 100) return;
  }
  assert.fail('钻石剑未绘制');
}

async function run() {
  const temp = await fs.mkdtemp(path.join(__dirname, '../build/minecraft-depth-'));
  const root = path.join(temp, 'workspace');
  const env = { ...process.env, COO_PARTICLES_PYTHON: process.env.COO_PARTICLES_PYTHON || 'python',
    COO_PARTICLES_NODE: process.execPath, COO_PARTICLES_CLIENT_DATA_DIR: path.join(temp, 'data') };
  delete env.ELECTRON_RUN_AS_NODE;
  env.COO_PARTICLES_REBUILD = '1';
  delete env.COO_PARTICLES_SKIP_BUILD;
  delete env.COO_PARTICLES_PORT;
  const output = process.env.COO_MINECRAFT_DEPTH_SCREENSHOTS;
  const save = async (name, data) => { if (output) await fs.writeFile(path.join(output, name + '.png'), data); };
  let app;
  try {
    await setup(root);
    if (output) await fs.mkdir(output, { recursive: true });
    const packaged = process.env.COO_MINECRAFT_PACKAGED_EXE;
    app = await _electron.launch({ executablePath: packaged || require('electron'), args: [...(packaged ? [] : [path.resolve(__dirname, '..')]),
      `--user-data-dir=${path.join(temp, 'profile')}`, '--enable-webgl', '--ignore-gpu-blocklist'], env, timeout: 60000 });
    const page = await app.firstWindow();
    await page.addInitScript(installGridProbe);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && /THREE.WebGLProgram/.test(message.text())) errors.push(message.text()); });
    await page.setViewportSize({ width: 1460, height: 960 });
    await page.waitForURL('**/project-workspace');
    await page.reload();
    await app.evaluate(({ dialog }, root) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] }); }, root);
    await page.getByRole('button', { name: '打开工作区' }).click();
    await page.getByText('来源：内置原版资源 · 1.21.1').waitFor();
    const open = name => page.getByRole('treeitem', { name, exact: true }).click();
    await open('SwordRing');
    const canvas = page.locator('canvas[aria-label="展示实体视口"]');
    await canvas.waitFor();
    const tab = text => page.locator('.dv-tab').filter({ hasText: text }).click();
    const search = page.locator('[data-display-panel="resources"] input[type="search"]');
    for (const text of ['钻石剑', 'diamond_sword']) {
      await tab('资源');
      await search.click({ timeout: 3000 });
      assert.ok(await search.evaluate(el => el === document.activeElement), 'first click focuses search');
      await page.keyboard.press('Control+a');
      if (text === '钻石剑') await page.keyboard.insertText(text);
      else await page.keyboard.type(text);
      await page.locator('[data-display-panel="resources"] .resource-row').filter({ hasText: 'minecraft:diamond_sword' }).waitFor({ timeout: 5000 });
      assert.equal(await search.inputValue(), text);
      assert.ok(await search.evaluate(el => el === document.activeElement), 'loading results retains focus');
      await tab('场景');
    }
    await page.getByRole('button', { name: '全景', exact: true }).click();
    await waitForSword(canvas);
    await canvas.click({ position: { x: 15, y: 80 } });
    await orbit(page, canvas, -.032);
    await page.mouse.wheel(0, -2020);
    await page.evaluate(() => { window.gridProbe.stable = 0; });
    await page.waitForFunction(() => window.gridProbe.stable > 20 && window.gridProbe.view[13] < 1.25);
    const probe = await page.evaluate(() => ({ ...window.gridProbe }));
    assert.ok(probe.view[13] > 0, 'Low view must look down at the ring');
    const results = [];
    for (const theme of ['glass-dark', 'glass-light']) {
      await page.evaluate(theme => { document.body.dataset.theme = theme; }, theme);
      const low = await canvas.screenshot();
      await save(`sword-ring-low-${theme}`, low);
      await page.evaluate(() => { window.gridProbe.hide = true; });
      await page.waitForFunction(() => window.gridProbe.hiddenOnLastDraw);
      const reference = await canvas.screenshot();
      await save(`sword-ring-grid-reference-${theme}`, reference);
      await page.evaluate(() => { window.gridProbe.hide = false; });
      await page.waitForFunction(() => !window.gridProbe.hiddenOnLastDraw);
      results.push({ theme, ...gridDifference(low, reference) });
    }
    console.log(JSON.stringify({ cameraY: probe.view[13], depthTest: probe.depthTest, depthWrite: probe.depthWrite, results }));
    assert.ok(probe.depthTest && !probe.depthWrite, 'Grid needs depth testing without filling the shared depth buffer');
    for (const result of results) {
      assert.ok(result.blade > 100 && result.handle > 40 && result.changedOther > 100, 'Both the model and grid must be visible');
      assert.ok(result.changedBlade === 0, 'Grid must not paint over the sword blades facing the camera');
      assert.ok(result.changedHandle === 0, 'Grid must not paint over the sword handles facing the camera');
    }
    await page.mouse.wheel(0, 2020);
    await orbit(page, canvas, -.11);
    await waitForSword(canvas);
    await save('sword-ring-below', await canvas.screenshot());
    await page.getByText('Sword0', { exact: true }).first().click();
    await save('sword-selection', await canvas.screenshot());
    const scale = page.locator('[data-field="scale"] input').nth(1);
    const button = name => page.getByRole('button', { name, exact: true });
    for (const number of ['1.25', '1.5']) {
      if (number === '1.25') {
        await button('重置布局').click();
        await page.getByRole('dialog', { name: '恢复默认面板布局？' }).getByRole('button', { name: '取消' }).click();
      } else {
        await button('创建排列').click();
        await button('编辑点集').click();
        const editor = page.frameLocator('iframe[title="排列 PointsBuilder"]');
        await editor.locator('.card[data-id]').first().click();
        const count = editor.locator('#paramEditorHost .row').filter({ hasText: /count|点数|数量/ }).first().locator('input').first();
        await count.click();
        await page.keyboard.press('Control+a');
        await page.keyboard.type('15');
        await button('返回 Display').click();
        await page.getByRole('dialog', { name: '排列 PointsBuilder 编辑器' }).waitFor({ state: 'hidden' });
        assert.equal(await page.locator('.members button').count(), 15);
      }
      await scale.click();
      assert.ok(await scale.evaluate(el => el === document.activeElement));
      await page.keyboard.press('Control+a');
      await page.keyboard.type(number);
      await page.keyboard.press('Tab');
      assert.equal(await scale.inputValue(), number);
      await tab('资源');
      await search.click();
      await page.keyboard.press('Control+a');
      await page.keyboard.type('stone');
      assert.equal(await search.inputValue(), 'stone');
      await tab('场景');
    }

    await open('Surfaces');
    await waitForSword(canvas);
    await save('surfaces', await canvas.screenshot());
    await open('SwordAnimation');
    const animated = page.locator('.stage canvas');
    await waitForSword(animated);
    await save('animation', await animated.screenshot());
    await open('SwordEmitter');
    const emitted = page.locator('.generator-preview canvas.preview-canvas');
    await waitForSword(emitted);
    await save('emitter', await emitted.screenshot());
    assert.deepEqual(errors, []);
  } finally {
    await app?.close();
    assert.equal(path.dirname(temp), path.resolve(__dirname, '../build'));
    assert.ok(path.basename(temp).startsWith('minecraft-depth-'));
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
