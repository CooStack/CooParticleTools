const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const projectKey = 'vue_emitter_generator_state_v2';
const origin = process.env.COO_TEST_URL || 'http://127.0.0.1:7608';
const output = resolve(__dirname, '../../../test-results/emitter-preview-workspace');

async function changedPixels(page, before, after) {
  return page.evaluate(async pngs => {
    const frames = await Promise.all(pngs.map(async png => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    }));
    let pixels = 0;
    for (let i = 0; i < frames[0].length; i += 4) {
      if ([0, 1, 2].some(channel => Math.abs(frames[0][i + channel] - frames[1][i + channel]) > 25)) pixels++;
    }
    return pixels;
  }, [before, after].map(buffer => buffer.toString('base64')));
}

(async () => {
  const { createEmitterCard, createGeneratorProject } = await import(pathToFileURL(resolve(__dirname, '../src/modules/generator/defaults.js')));
  const particle = { lifeMin: 80, lifeMax: 80, sizeMin: 0.8, sizeMax: 0.8 };
  const project = createGeneratorProject({
    playing: false,
    emitters: [
      createEmitterCard({ id: 'pulse', name: 'Pulse', emission: { mode: 'burst', startTick: 30, burstInterval: 12 }, particle: { ...particle, countMin: 1, countMax: 1 } }),
      createEmitterCard({ id: 'other', name: 'Other', emission: { mode: 'once', startTick: 30 }, emitter: { offset: { x: -2, y: 1, z: 0 } }, particle: { ...particle, countMin: 2, countMax: 2 } })
    ]
  });
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  try {
    for (const [name, viewport] of Object.entries({ desktop: { width: 1480, height: 960 }, mobile: { width: 390, height: 844 } })) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(({ key, fixture }) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(fixture));
      }, { key: projectKey, fixture: project });
      await page.goto(`${origin}/generator`);
      const timeline = page.getByRole('group', { name: '预览时间条' });
      const slider = timeline.getByRole('slider');
      const track = slider.locator('.timeline-track');
      const canvas = page.locator('.generator-canvas canvas');
      const capture = async () => {
        await canvas.scrollIntoViewIfNeeded();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const { x, y, width, height } = await canvas.boundingBox();
        return page.screenshot({ clip: { x, y: y + height * 0.1, width, height: height * 0.65 } });
      };
      const stat = page.locator('[data-stat="particles"]');
      const section = page.locator('.generator-path-window');
      const inspector = section.locator('.path-inspector');
      const compact = page.getByRole('navigation', { name: '路径面板', exact: true });
      const compactEmitter = page.getByRole('navigation', { name: '发射器面板', exact: true });
      const readProject = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), projectKey);
      const kotlin = () => page.locator('.kotlin-output').textContent();
      const waitTick = value => page.waitForFunction(value => document.querySelector('[data-stat="tick"]')?.textContent === `Tick ${value}`, value);
      const waitParticles = count => page.waitForFunction(count => document.querySelector('[data-stat="particles"]')?.textContent === `粒子 ${count}`, count);
      const readPath = async key => (await readProject()).emitters[0][key];

      await timeline.getByRole('button', { name: '单步前进' }).click();
      await timeline.getByRole('button', { name: '单步前进' }).click();
      await waitTick(2);
      await page.getByText('等待首次发射 · Tick 30', { exact: true }).waitFor();
      await waitParticles(0);
      const before = await capture();
      await timeline.getByRole('button', { name: '跳到首次发射' }).click();
      await waitTick(30);
      await waitParticles(3);
      const after = await capture();
      assert.ok(await changedPixels(page, before, after) > 15, `${name} should render particles at Tick 30`);
      await timeline.screenshot({ path: resolve(output, `${name}-tick30.png`) });

      const max = Number(await slider.getAttribute('aria-valuemax'));
      await slider.scrollIntoViewIfNeeded();
      const rect = await track.boundingBox();
      const at = tick => rect.x + rect.width * tick / max;
      await page.mouse.move(at(30), rect.y + 2);
      await page.mouse.down();
      await page.mouse.move(at(2), rect.y + 2, { steps: 8 });
      await page.mouse.up();
      await waitTick(2);
      await waitParticles(0);
      await page.getByText('等待首次发射 · Tick 30', { exact: true }).waitFor();
      const rewindPixels = await changedPixels(page, before, await capture());
      assert.ok(rewindPixels < 5, `${name} rewind should restore the empty frame (${rewindPixels} changed pixels)`);

      await timeline.getByRole('button', { name: '跳到首次发射' }).click();
      await waitParticles(3);
      const fullKotlin = await kotlin();
      const enabled = (await readProject()).emitters.map(card => card.enabled);
      if (name === 'mobile') await compactEmitter.getByRole('button', { name: '对象' }).click();
      await page.getByRole('button', { name: '仅预览此发射器：Pulse' }).click();
      if (name === 'mobile') await compactEmitter.getByRole('button', { name: '预览' }).click();
      await waitParticles(1);
      assert.equal(await kotlin(), fullKotlin);
      assert.deepEqual((await readProject()).emitters.map(card => card.enabled), enabled);
      await page.getByRole('button', { name: '恢复全部' }).click();
      await waitParticles(3);
      assert.equal(await kotlin(), fullKotlin);
      assert.deepEqual((await readProject()).emitters.map(card => card.enabled), enabled);

      await page.getByRole('button', { name: '路径工作区', exact: true }).click();
      await section.getByRole('button', { name: '粒子路径', exact: true }).waitFor();
      const applyRing = async () => {
        await inspector.getByRole('button', { name: '预设', exact: true }).click();
        await inspector.getByRole('button', { name: /圆环/ }).click();
        await inspector.getByRole('button', { name: '替换路径' }).click();
      };
      const editAnchor = async number => {
        await inspector.getByRole('button', { name: '锚点', exact: true }).click();
        const x = inspector.locator('.anchor-editor .numeric-input__field').first();
        await x.fill(String(number));
        await x.press('Enter');
      };
      const checkHint = async text => {
        if (name === 'mobile') await compact.getByRole('button', { name: '预览' }).click();
        await page.getByText(text, { exact: true }).waitFor();
        if (name === 'mobile') await compact.getByRole('button', { name: '配置' }).click();
      };
      const originalMotion = await readPath('previewMotion');
      await inspector.getByRole('checkbox', { name: '启用路径', exact: true }).check();
      await applyRing();
      await editAnchor(7.25);
      const particlePath = await readPath('path');
      assert.equal(particlePath.points[0].position.x, 7.25);
      assert.deepEqual(await readPath('previewMotion'), originalMotion);
      const particleKotlin = await kotlin();
      assert.match(particleKotlin, /CParticlePathGeometry/);
      await checkHint('粒子路径 · 粒子的运动轨迹');

      await section.getByRole('button', { name: '发射器运动预览', exact: true }).click();
      await inspector.getByText('Pulse / 发射器运动预览', { exact: true }).waitFor();
      await applyRing();
      await editAnchor(9.75);
      const sourcePath = await readPath('previewMotion');
      assert.equal(sourcePath.points[0].position.x, 9.75);
      assert.deepEqual(await readPath('path'), particlePath);
      assert.equal(await kotlin(), particleKotlin);
      await checkHint('发射源运动 · 仅 Web 预览');
      await section.getByRole('button', { name: '粒子路径', exact: true }).click();
      await inspector.getByText('Pulse / 粒子路径', { exact: true }).waitFor();
      await editAnchor(8.25);
      assert.equal((await readPath('path')).points[0].position.x, 8.25);
      assert.deepEqual(await readPath('previewMotion'), sourcePath);
      assert.notEqual(await kotlin(), particleKotlin);
      assert.equal(await stat.count(), 1);
      await page.screenshot({ path: resolve(output, `${name}-paths.png`) });

      await inspector.getByRole('checkbox', { name: '启用路径', exact: true }).uncheck();
      await page.getByRole('button', { name: '路径工作区', exact: true }).click();
      if (name === 'mobile') await compactEmitter.getByRole('button', { name: '对象' }).click();
      const projectTab = page.getByText('项目与变量', { exact: true });
      if (!await projectTab.isVisible()) {
        const objectsGroup = page.locator('.dv-groupview').filter({ has: page.getByText('对象', { exact: true }) });
        await objectsGroup.locator('.dv-tabs-overflow-dropdown-root').click();
      }
      await projectTab.click();
      const refiner = page.getByRole('spinbutton', { name: '插值点数 / 单位距离' });
      await refiner.fill('2.75');
      await refiner.press('Enter');
      await page.getByRole('checkbox', { name: '启用插值补偿' }).check();
      assert.deepEqual((await readProject()).interpolator, { enabled: true, refiner: 2.75 });
      assert.match(await kotlin(), /enableInterpolator = true\s+emittersInterpolator\.setRefiner\(2\.75\)/);
      if (name === 'mobile') await compactEmitter.getByRole('button', { name: '预览' }).click();
      await timeline.getByRole('button', { name: '跳到首次发射' }).click();
      await page.waitForFunction(() => Number(document.querySelector('[data-stat="particles"]')?.textContent.split(' ')[1]) > 3);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS desktop and 390px preview timeline, canvas pixels, solo, independent paths, and class interpolation');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
