const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createRequire } = require('node:module');
const { setTimeout: delay } = require('node:timers/promises');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { _electron } = runtime('playwright');
const executablePath = require('electron');
const appDirectory = path.resolve(__dirname, '..');

async function fileContaining(file, pattern) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const text = await fs.readFile(file, 'utf8').catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    if (pattern.test(text)) return text;
    await delay(100);
  }
  assert.fail(`No matching content in ${file}: ${pattern}`);
}

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'coo-particle-workspace-'));
  const profile = path.join(temporary, 'profile');
  const root = path.join(temporary, 'Workspace With Spaces');
  const secondRoot = path.join(temporary, 'Another Workspace');
  const modulePath = path.join(root, 'common');
  const targetDir = path.join(modulePath, 'src/main/kotlin/cn/coostack/effects');
  const projectDir = path.join(root, 'particle-tools/common/cn/coostack/effects');
  await fs.mkdir(targetDir, { recursive: true });
  const mainSourcePackage = path.join(secondRoot, 'src/main/kotlin/cn/coostack/effects');
  await fs.mkdir(mainSourcePackage, { recursive: true });
  const env = {
    ...process.env,
    COO_PARTICLES_PYTHON: process.env.COO_PARTICLES_PYTHON || 'python',
    COO_PARTICLES_NODE: process.execPath,
    COO_PARTICLES_CLIENT_DATA_DIR: path.join(temporary, 'client-data'),
  };
  delete env.COO_PARTICLES_REBUILD;
  delete env.COO_PARTICLES_SKIP_BUILD;
  delete env.COO_PARTICLES_PORT;
  const args = [appDirectory, `--user-data-dir=${profile}`];
  const launch = (...files) => _electron.launch({ executablePath, args: [...args, ...files], env, timeout: 60000 });
  let app;
  try {
    app = await launch();
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.waitForURL('**/project-workspace', { timeout: 60000 });
    await app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()] });
      dialog.showSaveDialog = async () => { throw new Error('Managed export should not open a save dialog'); };
    }, [root, modulePath, secondRoot]);

    assert.equal(await page.locator('.particle-explorer').count(), 0);
    await page.locator('.workspace-empty').getByRole('button', { name: '打开工作区' }).click();
    await page.locator('.workspace-empty').getByRole('button', { name: '绑定模块' }).click();
    await page.getByLabel('根包名').fill('cn.coostack');
    await page.getByRole('button', { name: '绑定', exact: true }).click();
    const moduleRow = page.getByRole('treeitem', { name: 'common', exact: true });
    const packageRow = page.getByRole('treeitem', { name: 'effects', exact: true });
    await packageRow.waitFor();
    assert.equal(await page.locator('.particle-explorer').getByRole('button', { name: '打开工作区' }).count(), 0);
    for (const segment of ['src', 'main', 'kotlin', 'cn', 'coostack']) {
      assert.equal(await page.getByRole('treeitem', { name: segment, exact: true }).count(), 1);
    }
    await moduleRow.click();
    assert.equal(await packageRow.count(), 0);
    await moduleRow.click();

    await packageRow.focus();
    await packageRow.press('Shift+F10');
    await page.getByRole('menuitem', { name: '新建', exact: true }).press('ArrowRight');
    await page.getByRole('menuitem', { name: '子包', exact: true }).click();
    await page.getByLabel('子包名').fill('effectsLab.fire');
    await page.getByRole('button', { name: '创建', exact: true }).click();
    await page.getByRole('treeitem', { name: 'fire', exact: true }).waitFor();
    assert.equal((await fs.stat(path.join(projectDir, 'effectsLab', 'fire'))).isDirectory(), true);
    await assert.rejects(fs.stat(path.join(targetDir, 'effectsLab', 'fire')), { code: 'ENOENT' });

    async function create(type, name, route) {
      await packageRow.click({ button: 'right' });
      await page.getByRole('menuitem', { name: '新建', exact: true }).click();
      await page.getByRole('menuitem', { name: type }).click();
      assert.match(await page.getByLabel('目标位置').textContent(), /common \/ cn\.coostack\.effects/);
      await page.getByLabel('项目名称').fill(name);
      await page.getByRole('button', { name: '创建', exact: true }).click();
      await page.waitForURL((url) => url.pathname === `/${route}` && url.searchParams.has('workspaceProject'));
      if (route !== 'generator') {
        await page.waitForFunction(() => document.querySelector('.editor-page-frame')?.contentDocument?.documentElement?.dataset.editorReady === 'true');
      }
    }

    await create('Emitter', 'Wave', 'generator');
    assert.equal(await page.locator('.generator-topbar').getByRole('link', { name: '返回项目', exact: true }).count(), 0);
    const emitter = path.join(projectDir, 'Wave.cpe');
    const waveKt = path.join(targetDir, 'Wave.kt');
    await page.getByRole('navigation', { name: '发射器属性分类' }).getByRole('button', { name: '形状', exact: true }).click();
    await page.locator('.generator-page label').filter({ hasText: '发射器类型' }).locator('.cp-select-trigger').click();
    await page.getByRole('option', { name: 'PointsBuilder', exact: true }).click();
    await page.getByRole('button', { name: '编辑 PointsBuilder', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/generator-pointsbuilder');
    const nestedBuilder = page.frameLocator('.editor-page-frame');
    await nestedBuilder.getByRole('link', { name: '返回 EmitterGenerator' }).waitFor();
    await page.waitForFunction(() => document.querySelector('.editor-page-frame')?.contentDocument?.documentElement?.dataset.editorReady === 'true');
    await nestedBuilder.locator('#inpProjectName').fill('TreeReturnBuilder');
    const waveRow = page.getByRole('treeitem', { name: 'Wave', exact: true });
    assert.match(await waveRow.getAttribute('title'), /Wave\.cpe$/);
    await waveRow.click();
    await page.waitForURL((url) => url.pathname === '/generator');
    assert.match(await fileContaining(emitter, /TreeReturnBuilder/), /"name": "TreeReturnBuilder"/);
    await page.getByRole('navigation', { name: '发射器属性分类' }).getByRole('button', { name: '运动', exact: true }).click();
    const blocks = page.locator('.collision-blocks');
    await blocks.getByRole('button', { name: '添加碰撞块' }).click();
    await blocks.getByRole('button', { name: '添加碰撞块' }).click();
    await blocks.getByRole('button', { name: '删除碰撞块 1' }).click();
    const centerY = blocks.getByRole('group', { name: '中心位置' }).getByRole('spinbutton', { name: 'Y', exact: true });
    await centerY.fill('-2.5');
    await centerY.press('Enter');
    const collisionProject = JSON.parse(await fileContaining(emitter, /"y": -2\.5/));
    assert.equal(collisionProject.previewCollisionBlocks.length, 1);
    assert.equal(collisionProject.previewCollisionBlocks[0].center.y, -2.5);
    await assert.rejects(fs.stat(waveKt), { code: 'ENOENT' });
    await fs.writeFile(waveKt, '// existing Kotlin');
    await page.getByRole('button', { name: 'Kotlin', exact: true }).click();
    await fileContaining(emitter, /"pageMode": "code"/);
    assert.equal(await fs.readFile(waveKt, 'utf8'), '// existing Kotlin', 'editor autosave must not touch Kotlin');
    await page.getByRole('button', { name: '保存代码', exact: true }).click();
    assert.match(await fileContaining(waveKt, /class Wave\b/), /^package cn\.coostack\.effects/);
    await page.getByRole('button', { name: '收起项目树' }).click();
    assert.equal(await moduleRow.count(), 0);
    await page.getByRole('button', { name: '展开项目树' }).click();
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    const divider = page.getByRole('separator', { name: '调整项目树宽度' });
    const start = await divider.boundingBox();
    const width = Number(await divider.getAttribute('aria-valuenow'));
    await page.mouse.move(start.x + start.width / 2, start.y + 80);
    await page.mouse.down();
    await page.mouse.move(start.x + 85, start.y + 80, { steps: 6 });
    await page.mouse.up();
    const draggedWidth = Number(await divider.getAttribute('aria-valuenow'));
    assert.ok(draggedWidth > width + 60);
    await divider.press('ArrowLeft');
    const finalWidth = draggedWidth - 16;
    assert.equal(Number(await divider.getAttribute('aria-valuenow')), finalWidth);
    assert.equal(await page.evaluate(() => {
      const explorer = document.querySelector('.particle-explorer').getBoundingClientRect();
      const view = document.querySelector('.particle-editor').getBoundingClientRect();
      return explorer.right <= view.left && view.right <= innerWidth && view.width > explorer.width;
    }), true);
    if (process.env.COO_WORKSPACE_SCREENSHOT) await page.screenshot({ path: process.env.COO_WORKSPACE_SCREENSHOT });

    await create('Composition', 'Circle', 'composition');
    assert.equal(await page.frameLocator('.editor-page-frame').getByRole('link', { name: '项目', exact: true }).count(), 0);
    const circleRow = page.getByRole('treeitem', { name: 'Circle', exact: true });
    const circleFile = path.join(projectDir, 'Circle.cpc');
    for (let round = 0; round < 3; round++) {
      await waveRow.click();
      const gl = await page.locator('.generator-page canvas.preview-canvas').evaluateHandle(canvas => canvas.getContext('webgl2'));
      assert.equal(await gl.evaluate(context => context.isContextLost()), false);
      const before = await fs.readFile(circleFile, 'utf8');
      if (!round) await page.route('**/editors/composition_builder.html?*', route => route.abort(), { times: 1 });
      await circleRow.click();
      await page.waitForURL(url => url.pathname === '/composition');
      assert.equal(await gl.evaluate(context => context.isContextLost()), true, 'leaving Emitter releases its WebGL context');
      await gl.dispose();
      if (!round) {
        await waveRow.click();
        await page.waitForURL(url => url.pathname === '/generator');
        assert.equal(await fs.readFile(circleFile, 'utf8'), before, 'an unready frame cannot overwrite the project');
        await circleRow.click();
      }
      await page.waitForFunction(() => document.querySelector('.editor-page-frame')?.contentDocument?.documentElement?.dataset.editorReady === 'true');
    }
    const editor = page.frameLocator('.editor-page-frame');
    const getPreviewSize = () => editor.locator('#threeHost').evaluate((host) => {
      const canvas = host.querySelector('canvas');
      return {
        frame: document.documentElement.clientWidth,
        width: host.clientWidth,
        canvas: canvas?.getBoundingClientRect().width,
        buffer: canvas?.width / Math.min(window.devicePixelRatio, 2)
      };
    });
    const previewFits = ({ width, canvas, buffer }) =>
      width > 0 && Math.abs(canvas - width) <= 2 && Math.abs(buffer - width) <= 2;
    const initial = await getPreviewSize();
    await divider.press('Shift+ArrowRight');
    let preview = await getPreviewSize();
    for (let attempt = 0; attempt < 20; attempt++) {
      if (preview.frame < initial.frame && previewFits(preview)) break;
      await delay(100);
      preview = await getPreviewSize();
    }
    assert.ok(preview.frame < initial.frame, `Editor width should shrink: ${JSON.stringify({ initial, preview })}`);
    assert.ok(previewFits(preview), `Canvas should match the resized viewport: ${JSON.stringify(preview)}`);
    await divider.press('Shift+ArrowLeft');
    const circleKt = path.join(targetDir, 'Circle.kt');
    await assert.rejects(fs.stat(circleKt), { code: 'ENOENT' });
    await page.evaluate(() => window.cooParticlesShell.runMenuCommand('export-kotlin'));
    assert.match(await fileContaining(circleKt, /class Circle\b/), /^package cn\.coostack\.effects/);

    await editor.locator('[data-act="open-builder-editor"]:visible').click();
    await page.waitForURL((url) => url.pathname === '/composition-pointsbuilder');
    await page.waitForFunction(() => document.querySelector('.editor-page-frame')?.contentDocument?.documentElement?.dataset.editorReady === 'true');
    await waveRow.click();
    await page.getByRole('alert').filter({ hasText: '请先返回 Composition' }).waitFor();
    await circleRow.click();
    await page.waitForURL((url) => url.pathname === '/composition' && !url.searchParams.has('workspaceDraft'));

    await create('PointsBuilder', 'Dots', 'pointsbuilder');
    const icons = await page.locator('.kind-file .tree-kind-icon').evaluateAll((items) => items.map(item => ({
      color: getComputedStyle(item).backgroundColor,
      icon: item.style.maskImage
    })));
    assert.equal(new Set(icons.map(item => item.color)).size, 3);
    assert.equal(new Set(icons.map(item => item.icon)).size, 3);
    const pointsBuilder = page.frameLocator('.editor-page-frame');
    assert.equal(await pointsBuilder.getByRole('link', { name: '项目', exact: true }).count(), 0);
    assert.equal(await pointsBuilder.getByRole('button', { name: '导出 JSON', exact: true }).count(), 0);
    assert.equal(await pointsBuilder.getByRole('button', { name: '导入 JSON', exact: true }).count(), 0);
    const dotsKt = path.join(targetDir, 'Dots.kt');
    await assert.rejects(fs.stat(dotsKt), { code: 'ENOENT' });
    await page.evaluate(() => window.cooParticlesShell.runMenuCommand('export-kotlin'));
    assert.match(await fileContaining(dotsKt, /fun Dots\(\)/), /^package cn\.coostack\.effects/);

    const compositionFixture = path.resolve(__dirname, '../../web/public/__perf__/MeteoriteMagicComposition.composition.json');
    await fs.copyFile(compositionFixture, circleFile);
    for (const file of [circleKt, dotsKt, waveKt]) await fs.writeFile(file, '// existing Kotlin');
    await page.getByRole('button', { name: '导出全部 Kotlin' }).click();
    const overwrite = page.getByRole('dialog', { name: '覆盖已有的 Kotlin 文件？' });
    await overwrite.getByText(circleKt, { exact: true }).waitFor();
    await overwrite.getByRole('button', { name: '覆盖一次', exact: true }).click();
    await overwrite.getByText(dotsKt, { exact: true }).waitFor();
    await overwrite.getByRole('button', { name: '覆盖所有', exact: true }).click();
    await page.getByText('已导出 3 · 跳过 0 · 失败 0', { exact: true }).waitFor();
    assert.match(await fs.readFile(circleKt, 'utf8'), /PointsBuilder\(\)/);
    for (const file of [circleKt, dotsKt, waveKt]) assert.match(await fs.readFile(file, 'utf8'), /^package cn\.coostack\.effects/);

    const loose = path.join(temporary, 'Loose project.cp');
    await fs.copyFile(emitter, loose);
    const forwarded = spawn(executablePath, [...args, loose], { env, windowsHide: true, stdio: 'ignore' });
    await once(forwarded, 'exit');
    await page.waitForURL((url) => url.pathname === '/generator' && !url.searchParams.has('workspaceProject'));
    assert.equal(await page.getByRole('button', { name: '导出全部 Kotlin' }).count(), 0);
    await page.locator('.generator-topbar').getByRole('link', { name: '返回项目', exact: true }).waitFor();
    await page.evaluate(() => window.cooParticlesShell.runMenuCommand('open-particle-workspace'));
    await page.waitForURL('**/project-workspace');
    await page.getByText('Another Workspace', { exact: true }).first().waitFor();
    assert.equal(await moduleRow.count(), 0, 'explicitly opening another root replaces the active tree');
    assert.equal(await page.getByText('Workspace With Spaces', { exact: true }).count(), 0);
    await page.getByRole('button', { name: '绑定主模块', exact: true }).click();
    assert.equal(await page.getByLabel('目标位置').textContent(), secondRoot);
    await page.getByLabel('根包名').fill('cn.coostack');
    await page.getByRole('button', { name: '绑定', exact: true }).click();
    await page.getByRole('treeitem', { name: '主模块', exact: true }).waitFor();
    assert.equal(await page.getByRole('treeitem', { name: 'src', exact: true }).count(), 1);
    await page.getByRole('treeitem', { name: 'effects', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: '新建', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Emitter' }).click();
    assert.equal(await page.getByLabel('目标位置').textContent(), '主模块 / cn.coostack.effects');
    await page.getByLabel('项目名称').fill('MainWave');
    await page.getByRole('button', { name: '创建', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/generator' && url.searchParams.has('workspaceProject'));
    await page.evaluate(() => window.cooParticlesShell.runMenuCommand('export-kotlin'));
    await fileContaining(path.join(mainSourcePackage, 'MainWave.kt'), /class MainWave\b/);
    await assert.rejects(fs.stat(path.join(secondRoot, 'src/src')), { code: 'ENOENT' });
    assert.deepEqual(errors, []);
    await app.close();
    app = await launch(path.join(projectDir, 'Dots.cpb'));
    const reopened = await app.firstWindow();
    await reopened.waitForURL((url) => url.pathname === '/pointsbuilder' && url.searchParams.has('workspaceProject'));
    await reopened.getByRole('treeitem', { name: 'Dots', exact: true }).waitFor();
    const reopenedDivider = reopened.getByRole('separator', { name: '调整项目树宽度' });
    await reopened.waitForFunction((width) =>
      document.querySelector('.explorer-divider')?.getAttribute('aria-valuenow') === String(width), finalWidth);
    assert.equal(Number(await reopenedDivider.getAttribute('aria-valuenow')), finalWidth);
    console.log('PASS desktop workspace: package tree, resizing, one active root, nested editor return, autosave, export and file opening.');
  } finally {
    await app?.close();
    assert.equal(path.dirname(path.resolve(temporary)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(temporary).startsWith('coo-particle-workspace-'));
    await fs.rm(temporary, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
