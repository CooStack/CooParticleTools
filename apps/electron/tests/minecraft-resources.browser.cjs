const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { _electron } = runtime('playwright');
const { PNG } = runtime('pngjs');
const packaged = process.env.COO_MINECRAFT_PACKAGED_EXE;
const executablePath = packaged || require('electron');
const workspace = require('../src/particle-workspace');

async function countPixels(canvas, predicate) {
  const frame = PNG.sync.read(await canvas.screenshot());
  let count = 0;
  for (let index = 0; index < frame.data.length; index += 4) {
    if (predicate(...frame.data.subarray(index, index + 4))) count++;
  }
  return count;
}

(async () => {
  const packagePath = process.env.COO_MINECRAFT_CLIENT_TEST_JAR;
  const languagePath = process.env.COO_MINECRAFT_CLIENT_TEST_ZH;
  assert.ok(packagePath && languagePath, 'Set COO_MINECRAFT_CLIENT_TEST_JAR and COO_MINECRAFT_CLIENT_TEST_ZH to the 1.21.1 files');
  const tempDirectory = await fs.realpath(os.tmpdir());
  const temp = await fs.mkdtemp(path.join(tempDirectory, 'coo-minecraft-browser-'));
  const root = path.join(temp, 'workspace');
  const launcher = path.join(temp, 'launcher');
  const jar = path.join(launcher, 'versions/1.21.1/client.jar');
  const locale = await fs.readFile(languagePath);
  const hash = createHash('sha1').update(locale).digest('hex');
  const localLanguage = path.join(launcher, 'assets/objects', hash.slice(0, 2), hash);
  await Promise.all([root, path.dirname(jar), path.dirname(localLanguage)].map(folder => fs.mkdir(folder, { recursive: true })));
  await fs.copyFile(packagePath, jar);
  const { createProjectPayload } = await import('../../web/src/modules/projects/project-types.js');
  const packageName = 'demo.preview';
  await fs.mkdir(path.join(root, 'src/main/kotlin/demo/preview'), { recursive: true });
  await workspace.openWorkspace(root, { create: true });
  await workspace.bindModule(root, root, packageName);
  const create = (type, name, data) => workspace.createWorkspaceProject(root, {
    type, name, modulePath: '', packageName, text: JSON.stringify(data),
  });
  const vec = (x = 0, y = x, z = x) => ({ x, y, z });
  const display = createProjectPayload('display', 'SwordPreview', { packageName });
  display.nodes.push({ id: 'Blade', name: 'Blade', parentId: null, kind: 'item', visible: true, resource: 'minecraft:diamond_sword',
    position: vec(), rotation: vec(), modelRotation: vec(), pivot: vec(), scale: vec(1), state: {}, facing: 'inherit' });
  const displayPath = await create('display', 'SwordPreview', display);
  const animation = createProjectPayload('animation', 'SwordAnimation', { packageName });
  animation.branches = [{ id: 'main', name: '主分支', parent: '', after: '', delay: 0 }];
  animation.assets.push({ id: 'sword', name: 'SwordPreview', type: 'display', ref: path.relative(root, displayPath).replaceAll('\\', '/') });
  animation.clips.push({ id: 'swing', name: 'Swing', asset: 'sword', branch: animation.branches[0].id, start: 0, end: 20,
    autoStop: true, position: vec(), path: '', pathStart: 0, pathEnd: 20, writes: [] });
  await create('animation', 'SwordAnimation', animation);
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
    const profile = path.join(temp, 'profile');
    const args = [...(packaged ? [] : [path.resolve(__dirname, '..')]), `--user-data-dir=${profile}`,
      '--proxy-server=http://127.0.0.1:9', '--enable-webgl', '--ignore-gpu-blocklist'];
    app = await _electron.launch({ executablePath, args, env, timeout: 60000 });
    assert.equal(await app.evaluate(({ app: electronApp }) => electronApp.isPackaged), Boolean(packaged));
    const page = await app.firstWindow();
    await page.context().route(url => /^https?:$/.test(url.protocol) && url.hostname !== '127.0.0.1', route => route.abort());
    await page.setViewportSize({ width: 1460, height: 960 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForURL('**/project-workspace', { timeout: 60000 });
    await app.evaluate(({ dialog }, selections) => {
      dialog.showOpenDialog = async () => {
        if (!selections.length) throw new Error('意外打开资源选择对话框');
        return { canceled: false, filePaths: [selections.shift()] };
      };
    }, [root, jar]);
    const openWorkspace = page.getByRole('button', { name: '打开工作区' });
    await openWorkspace.waitFor({ timeout: 10000 }).catch(async error => {
      const status = await page.locator('body').innerText();
      throw new Error(`工作区未就绪：${status.slice(0, 300)}；页面错误：${errors.join('；')}`, { cause: error });
    });
    await openWorkspace.click();
    const settings = page.getByRole('region', { name: 'Minecraft 版本与资源' });
    await settings.getByText('来源：内置原版资源 · 1.21.1').waitFor();
    const divider = page.getByRole('separator', { name: '调整项目树宽度' });
    await divider.press('Home');
    await page.waitForFunction(() => Number(document.querySelector('.explorer-divider')?.getAttribute('aria-valuenow')) <= 188);
    const browse = settings.getByRole('button', { name: '浏览资源' });
    await browse.click();
    const browser = page.getByRole('region', { name: 'Minecraft 资源浏览器' });
    const search = browser.getByRole('searchbox');
    await search.fill('橡木楼梯');
    const result = browser.getByRole('button', { name: /橡木楼梯.*minecraft:oak_stairs.*方块/ });
    await result.click();
    await result.locator('img').waitFor();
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
    const screenshot = process.env.COO_MINECRAFT_BROWSER_SCREENSHOT;
    if (screenshot) await page.screenshot({ path: screenshot });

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
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Minecraft 资源' }).waitFor({ state: 'hidden' });

    const catalog = () => page.evaluate(root => window.cooParticlesShell.listWorkspaceMinecraftResources(root), root);
    const builtin = await catalog();
    assert.equal(builtin.locale, 'zh_cn');
    assert.equal(builtin.resources.length, 2393);
    await settings.getByRole('button', { name: '选择客户端包' }).click();
    await settings.getByText('来源：本地客户端 · 1.21.1').waitFor();
    await settings.getByText(jar, { exact: true }).waitFor();
    const manual = await catalog();
    assert.equal(manual.locale, 'en_us');
    assert.notEqual(manual.revision, builtin.revision);
    const readAt = (revision, resourcePath = 'assets/minecraft/lang/en_us.json') => page.evaluate(
      ({ root, revision, resourcePath }) => window.cooParticlesShell.readWorkspaceMinecraftResource({ root, revision, path: resourcePath }),
      { root, revision, resourcePath },
    );
    assert.match((await readAt(builtin.revision)).message, /已更换/);
    await fs.writeFile(localLanguage, locale);
    const localizedManual = await catalog();
    assert.equal(localizedManual.locale, 'zh_cn');
    assert.notEqual(localizedManual.revision, manual.revision);
    await page.reload();
    await settings.getByText(jar, { exact: true }).waitFor();
    const prefsFile = path.join(profile, 'minecraft-client-sources.json');
    const preferenceKey = createHash('sha256').update(root).digest('hex');
    assert.equal(JSON.parse(await fs.readFile(prefsFile, 'utf8'))[preferenceKey], jar);
    await fs.writeFile(prefsFile, JSON.stringify({ [preferenceKey]: path.join(launcher, 'missing-legacy.jar') }));
    await page.reload();
    await settings.getByRole('alert').filter({ hasText: '文件不存在' }).waitFor();
    const restore = settings.getByRole('button', { name: '恢复内置资源' });
    await restore.press('Enter');
    await settings.getByText('来源：内置原版资源 · 1.21.1').waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent === '浏览资源');
    assert.equal(JSON.parse(await fs.readFile(prefsFile, 'utf8'))[preferenceKey], null);
    assert.equal((await catalog()).revision, builtin.revision);
    assert.match((await readAt(localizedManual.revision)).message, /已更换/);
    assert.match((await readAt(builtin.revision, 'main.class')).message, /只能读取/);

    await page.getByRole('treeitem', { name: 'SwordPreview', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/display');
    const swordPixels = (red, green, blue) => green > red + 25 && blue > red + 25;
    const displayCanvas = page.locator('canvas[aria-label="展示实体视口"]');
    await displayCanvas.or(page.locator('.display-alert')).first().waitFor();
    assert.equal(await page.locator('.display-alert').count(), 0, (await page.locator('.display-alert').allTextContents()).join('\n'));
    await page.getByRole('button', { name: '全景', exact: true }).click();
    await assertEventually(() => countPixels(displayCanvas, swordPixels), count => count > 10, 'Display should paint the sword');
    assert.equal(await page.locator('.display-alert').count(), 0);

    await page.getByRole('treeitem', { name: 'SwordAnimation', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/animation');
    const animated = page.locator('.stage canvas');
    await page.locator('[data-rendered-tick="0"]').waitFor();
    await assertEventually(() => countPixels(animated, swordPixels), count => count > 10, 'Animation should paint the sword');
    const withSword = await countPixels(animated, swordPixels);
    const playhead = page.getByRole('spinbutton', { name: '播放头' });
    await playhead.fill('25');
    await playhead.press('Enter');
    await page.locator('[data-rendered-tick="25"]').waitFor();
    assert.ok(await countPixels(animated, swordPixels) < withSword, 'The sword should leave at the planned tick');
    assert.equal(await page.locator('.display-error').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`PASS Minecraft ${packaged ? 'packaged' : 'development'} Electron: offline Chinese UI, 2393 entries, sources, .cpd and Animation.`);
  } finally {
    await app?.close();
    assert.equal(path.dirname(temp), tempDirectory);
    assert.ok(path.basename(temp).startsWith('coo-minecraft-browser-'));
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

async function assertEventually(read, condition, message) {
  let result;
  for (let attempt = 0; attempt < 20; attempt++) {
    result = await read();
    if (condition(result)) return;
  }
  assert.fail(`${message}: ${result}`);
}
