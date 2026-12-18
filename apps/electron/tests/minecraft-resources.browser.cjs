const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { _electron } = runtime('playwright');
const { PNG } = runtime('pngjs');
const executablePath = require('electron');

(async () => {
  const packagePath = process.env.COO_MINECRAFT_CLIENT_TEST_JAR;
  const languagePath = process.env.COO_MINECRAFT_CLIENT_TEST_ZH;
  assert.ok(packagePath && languagePath, 'Set COO_MINECRAFT_CLIENT_TEST_JAR and COO_MINECRAFT_CLIENT_TEST_ZH to the 1.21.1 files');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'coo-minecraft-browser-'));
  const root = path.join(temp, 'workspace');
  const launcher = path.join(temp, 'launcher');
  const jar = path.join(launcher, 'versions/1.21.1/client.jar');
  const locale = await fs.readFile(languagePath);
  const hash = createHash('sha1').update(locale).digest('hex');
  const localLanguage = path.join(launcher, 'assets/objects', hash.slice(0, 2), hash);
  await Promise.all([root, path.dirname(jar), path.dirname(localLanguage)].map(folder => fs.mkdir(folder, { recursive: true })));
  await Promise.all([fs.copyFile(packagePath, jar), fs.writeFile(localLanguage, locale)]);
  const env = {
    ...process.env,
    COO_PARTICLES_PYTHON: process.env.COO_PARTICLES_PYTHON || 'python',
    COO_PARTICLES_NODE: process.execPath,
    COO_PARTICLES_CLIENT_DATA_DIR: path.join(temp, 'client-data'),
    COO_PARTICLES_SKIP_BUILD: '1',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.COO_PARTICLES_REBUILD;
  delete env.COO_PARTICLES_PORT;
  let app;
  try {
    app = await _electron.launch({ executablePath, args: [path.resolve(__dirname, '..'), `--user-data-dir=${path.join(temp, 'profile')}`], env, timeout: 60000 });
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForURL('**/project-workspace', { timeout: 60000 });
    await app.evaluate(({ dialog }, selections) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selections.shift()] });
    }, [root, jar]);
    await page.getByRole('button', { name: '打开工作区' }).click();
    await page.getByRole('button', { name: '选择客户端包' }).click();
    await page.getByRole('button', { name: '浏览资源' }).click();
    const browser = page.getByRole('region', { name: 'Minecraft 资源浏览器' });
    const search = browser.getByRole('searchbox');
    await search.fill('橡木楼梯');
    const result = browser.getByRole('button', { name: /橡木楼梯.*minecraft:oak_stairs.*方块/ });
    await result.click();
    await browser.getByText('facing', { exact: true }).waitFor();
    const preview = browser.locator('.minecraft-preview');
    await preview.locator('canvas').waitFor();
    await page.waitForFunction(() => document.querySelector('.minecraft-preview[aria-busy="false"]'));
    assert.equal(await preview.getByRole('alert').count(), 0);
    const canvasBounds = await preview.locator('canvas').boundingBox();
    assert.ok(canvasBounds?.width > 0 && canvasBounds.height > 0, JSON.stringify(canvasBounds));
    const frame = PNG.sync.read(await page.screenshot({ clip: canvasBounds }));
    const distinct = new Set();
    for (let index = 0; index < frame.data.length; index += 4) distinct.add(frame.data.readUInt32BE(index));
    assert.ok(distinct.size > 12, `The Minecraft preview is blank (${distinct.size} colors)`);
    assert.equal(await result.getAttribute('draggable'), 'false', 'the workspace catalog has no drop target');
    assert.equal(await browser.getByRole('button', { name: '使用此资源' }).count(), 0);

    for (const [id, label] of [
      ['oak_fence', '方块'], ['glass_pane', '方块'], ['redstone_wire', '方块'], ['lava', '方块'],
      ['diamond_sword', '物品'], ['leather_chestplate', '物品'], ['trident', '物品'], ['shield', '物品'],
      ['chest', '方块'], ['white_banner', '方块'], ['oak_hanging_sign', '方块'], ['dragon_head', '方块'],
      ['blue_shulker_box', '方块'], ['conduit', '方块'], ['decorated_pot', '方块'], ['end_gateway', '方块'], ['red_bed', '方块'],
    ]) {
      await search.fill(`minecraft:${id}`);
      await browser.getByRole('button', { name: new RegExp(`minecraft:${id} · ${label}$`) }).click();
      await page.waitForFunction(() => document.querySelector('.minecraft-preview[aria-busy="false"]'));
      assert.equal(await preview.getByRole('alert').count(), 0, `${id}: ${await preview.innerText()}`);
    }
    const screenshot = process.env.COO_MINECRAFT_BROWSER_SCREENSHOT;
    if (screenshot) await page.screenshot({ path: screenshot });
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Minecraft 资源' }).waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log('PASS Minecraft browser: real 1.21.1 Chinese search, legal states and rendered assets.');
  } finally {
    await app?.close();
    assert.equal(path.dirname(temp), os.tmpdir());
    assert.ok(path.basename(temp).startsWith('coo-minecraft-browser-'));
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
