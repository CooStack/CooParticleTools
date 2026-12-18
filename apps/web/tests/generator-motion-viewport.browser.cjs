const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { chromium } = runtime('playwright');
const storageKey = 'vue_emitter_generator_state_v2';

async function assertMotionPixels(canvas, name) {
  const screenshot = await canvas.screenshot({ path: path.join(os.tmpdir(), `coo-emitter-motion-${name}.png`) });
  const colors = await canvas.page().evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const counts = { arrow: 0, box: 0 };
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (r >= 65 && r <= 155 && g > 160 && b > 200 && b - g > 12 && g - r > 60) counts.arrow++;
      if (r > 145 && g > 65 && b > 150 && r - g > 45 && b - r > 4 && b - r < 50) counts.box++;
    }
    return counts;
  }, screenshot.toString('base64'));
  assert.ok(colors.arrow > 3 && colors.box > 8, `${name}: both motion guides are visible in the canvas ${JSON.stringify(colors)}`);
}

(async () => {
  const { createGeneratorProject } = await import('../src/modules/generator/defaults.js');
  const project = createGeneratorProject({
    playing: false,
    previewCollisionBlocks: [
      { id: 'left', center: { x: -0.5, y: -0.5, z: 0 }, size: { x: 0.2, y: 0.3, z: 0.4 } },
      { id: 'right', center: { x: 0.5, y: -0.5, z: 0 }, size: { x: 0.2, y: 0.3, z: 0.4 } }
    ]
  });
  const card = project.emitters[0];
  card.particle.velocity = { x: 0, y: 0, z: 0 };
  project.parameters.variables = [{ name: 'spread', type: 'Vec3', value: 'Vec3(0.1, 0.2, 0.3)' }];
  card.bindings = { 'particle.velocityRandom': 'spread', 'particle.velocity.y': 'tick * 0.5' };
  project.doTick.source = 'spread = Vec3((tick + 1) * 0.1, 0.2, 0.3)';

  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  try {
    const url = `${process.env.COO_TEST_URL || 'http://127.0.0.1:5174'}/generator`;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ storageKey, project }) => localStorage.setItem(storageKey, JSON.stringify(project)), { storageKey, project });
    await page.goto(url);
    const canvas = page.locator('.generator-canvas canvas');
    const category = (name) => page.getByRole('navigation', { name: '发射器属性分类' }).getByRole('button', { name, exact: true });
    const view = (action, arg) => page.locator('.generator-canvas').evaluate(({ __vueParentComponent }, { action, arg }) => {
      const { scene, camera, canvas, controls, collisionBlocks } = __vueParentComponent.setupState.threePreview.getInteractionContext();
      const rect = canvas.getBoundingClientRect();
      const projectPoint = (point) => {
        point.project(camera);
        return { x: rect.left + (point.x + 1) * rect.width / 2, y: rect.top + (1 - point.y) * rect.height / 2 };
      };
      const group = scene.getObjectByName('emitter-velocity-overlay');
      const arrow = scene.getObjectByName('emitter-velocity-direction');
      const random = scene.getObjectByName('emitter-velocity-random');
      const helper = scene.getObjectByName('collision-selection-transform');
      if (action === 'motion') return { visible: group.visible, arrow: arrow.visible, size: random.scale.toArray(), end: random.position.toArray() };
      if (action === 'blocks') return collisionBlocks.children.map(mesh => ({
        center: mesh.position.toArray(), size: mesh.scale.toArray(), rotation: mesh.quaternion.toArray(),
        screen: projectPoint(mesh.position.clone()), selected: mesh.children[0].material.depthTest === false
      }));
      if (action === 'gizmo') return { visible: helper.visible, mode: helper.controls.mode, orbit: controls.enabled };
      const gizmo = helper.controls;
      const pivot = gizmo.object.position.clone();
      const size = pivot.distanceTo(camera.position) * Math.min(1.9 * Math.tan(Math.PI * camera.fov / 360) / camera.zoom, 7) * gizmo.size / 4;
      const axis = arg;
      for (let index = 0; index < 72; index++) {
        const angle = index * Math.PI / 36;
        const start = pivot.clone();
        const end = pivot.clone();
        if (gizmo.mode === 'rotate') {
          start.x += size * 0.5 * Math.cos(angle);
          start.z += size * 0.5 * Math.sin(angle);
          end.x += size * Math.cos(angle + 1);
          end.z += size * Math.sin(angle + 1);
        } else {
          start.x += size * (0.4 + index / 100);
          end.x += size * 2.5;
        }
        const screen = projectPoint(start);
        gizmo.pointerHover({ x: (screen.x - rect.left) / rect.width * 2 - 1, y: 1 - (screen.y - rect.top) / rect.height * 2 });
        if (gizmo.axis === axis) return { start: screen, end: projectPoint(end) };
      }
      throw new Error(`Cannot locate ${gizmo.mode} ${axis} handle`);
    }, { action, arg });

    await category('形状').click();
    const assertAlignment = async (target) => {
      const positions = await target.locator('.base-param-grid').evaluate((grid) =>
        [...grid.querySelectorAll('.cp-select-trigger, .bindable-field input')].map(element => element.getBoundingClientRect().left));
      assert.equal(positions.length, 3);
      assert.ok(positions.every(left => Math.abs(left - positions[0]) <= 1), JSON.stringify(positions));
    };
    await assertAlignment(page);
    await category('运动').click();
    assert.deepEqual(await view('motion'), { visible: true, arrow: false, size: [0.1, 0.2, 0.3], end: [0, 0, 0] });
    await page.getByRole('button', { name: '单步前进', exact: true }).click();
    assert.deepEqual(await view('motion'), { visible: true, arrow: true, size: [0.2, 0.2, 0.3], end: [0, 0.5, 0] });
    await assertMotionPixels(canvas, 'desktop');
    await category('形状').click();
    assert.equal((await view('motion')).visible, false);

    const initial = await view('blocks');
    const [a, b] = initial.map(({ screen }) => screen);
    await page.mouse.move(Math.min(a.x, b.x) - 30, Math.min(a.y, b.y) - 30);
    await page.mouse.down();
    await page.mouse.move(Math.max(a.x, b.x) + 30, Math.max(a.y, b.y) + 30, { steps: 5 });
    await page.locator('.collision-selection-box').waitFor();
    await page.mouse.up();
    assert.deepEqual((await view('blocks')).map(block => block.selected), [true, true]);

    const dragGizmo = async (key, mode, axis, cancel = false) => {
      await page.keyboard.press(key);
      assert.deepEqual(await view('gizmo'), { visible: true, mode, orbit: true });
      const { start, end } = await view('handle', axis);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.keyboard.down('Shift');
      await page.mouse.move(end.x, end.y, { steps: 8 });
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
      await page.keyboard.up('Shift');
      assert.equal((await view('gizmo')).orbit, true);
    };
    await dragGizmo('v', 'translate', 'X');
    const moved = await view('blocks');
    const dx = moved[0].center[0] - initial[0].center[0];
    assert.ok(dx > 0 && Math.abs(dx / 0.5 - Math.round(dx / 0.5)) < 1e-7);
    assert.equal(moved[1].center[0] - initial[1].center[0], dx);
    await dragGizmo('s', 'scale', 'X');
    const scaled = await view('blocks');
    const factor = scaled[0].size[0] / moved[0].size[0];
    assert.ok(factor > 1 && Math.abs(factor / 0.125 - Math.round(factor / 0.125)) < 1e-7, String(factor));
    await dragGizmo('r', 'rotate', 'Y', true);
    assert.deepEqual(await view('blocks'), scaled);
    await dragGizmo('r', 'rotate', 'Y');
    const rotated = await view('blocks');
    const angle = Math.atan2(rotated[0].rotation[1], rotated[0].rotation[3]) * 360 / Math.PI;
    assert.ok(Math.abs(angle) > 1 && Math.abs(angle / 15 - Math.round(angle / 15)) < 1e-7, String(angle));
    await page.keyboard.press('Control+z');
    const undone = await view('blocks');
    assert.deepEqual(undone.map(({ rotation }) => rotation), scaled.map(({ rotation }) => rotation));

    await page.getByRole('button', { name: '设置', exact: true }).click();
    const snapField = page.getByRole('spinbutton', { name: '碰撞块位移步长' });
    await snapField.fill('0.25');
    await snapField.press('Enter');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).settings.collisionMoveSnap === 0.25, storageKey);
    assert.deepEqual(errors, []);

    const compact = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await compact.addInitScript(({ storageKey, project }) => localStorage.setItem(storageKey, JSON.stringify(project)), { storageKey, project });
    await compact.goto(url);
    const nav = compact.getByRole('navigation', { name: '发射器面板' });
    await nav.getByRole('button', { name: '配置' }).click();
    await compact.getByRole('button', { name: '形状', exact: true }).click();
    await assertAlignment(compact);
    await compact.getByRole('button', { name: '运动', exact: true }).click();
    await nav.getByRole('button', { name: '预览' }).click();
    await compact.getByRole('button', { name: '单步前进', exact: true }).click();
    await assertMotionPixels(compact.locator('.generator-canvas canvas'), 'compact');
    console.log('PASS collision marquee and gizmos, motion helpers by tick, appearance field alignment at desktop and compact widths.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
