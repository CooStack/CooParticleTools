const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { openWorkspace, bindModule, createWorkspaceProject, createWorkspacePackage, exportWorkspaceKotlin } =
  require('../src/particle-workspace');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { _electron } = runtime('playwright');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'coo-project-actions-'));
  const root = path.join(temporary, 'Workspace');
  const packageName = 'cn.coostack.effects';
  const main = { modulePath: 'main', packageName };
  let app;
  try {
    await fs.mkdir(root);
    await openWorkspace(root, { create: true });
    for (const name of ['main', 'shared']) {
      const module = path.join(root, name);
      await fs.mkdir(module);
      await bindModule(root, module, packageName);
    }
    await createWorkspacePackage(root, { ...main, name: 'fire.nested' });
    const { createProjectPayload } = await import('../../web/src/modules/projects/project-types.js');
    const payload = createProjectPayload('generator', 'Wave', main);
    payload.emitters.push({ ...payload.emitters[0], id: 'secondary', name: 'Secondary' });
    const original = await createWorkspaceProject(root, {
      ...main, name: 'Wave', type: 'generator', text: JSON.stringify(payload)
    });
    const batchFiles = [];
    for (const [name, type] of [['BatchA', 'generator'], ['BatchB', 'pointsbuilder'], ['BatchC', 'generator']]) {
      batchFiles.push(await createWorkspaceProject(root, {
        ...main, name, type, text: JSON.stringify(createProjectPayload(type, name, main))
      }));
    }
    const nestedPackage = `${packageName}.fire.nested`;
    const nestedProject = await createWorkspaceProject(root, {
      ...main, packageName: nestedPackage, name: 'NestedDots', type: 'pointsbuilder',
      text: JSON.stringify(createProjectPayload('pointsbuilder', 'NestedDots'))
    });
    const projectDir = path.dirname(original);
    const kotlin = `package ${packageName}\n\nval example = 1\n`;
    const exported = await exportWorkspaceKotlin(original, kotlin);
    app = await _electron.launch({
      executablePath: require('electron'),
      args: [path.resolve(__dirname, '..'), `--user-data-dir=${path.join(temporary, 'profile')}`],
      env: {
        ...process.env, COO_PARTICLES_PYTHON: process.env.COO_PARTICLES_PYTHON || 'python',
        COO_PARTICLES_NODE: process.execPath, COO_PARTICLES_CLIENT_DATA_DIR: path.join(temporary, 'client-data'),
        COO_PARTICLES_SKIP_BUILD: '1', COO_PARTICLES_REBUILD: '0'
      },
      timeout: 60000
    });
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.waitForURL('**/project-workspace', { timeout: 60000 });
    await app.evaluate(({ dialog }, root) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] });
    }, root);
    await page.getByRole('button', { name: '打开工作区', exact: true }).click();

    const row = (name) => page.getByRole('treeitem', { name, exact: true });
    const menuItem = (name) => page.getByRole('menuitem', { name, exact: true });
    await row('coostack').first().click({ button: 'right' });
    await menuItem('新建').press('ArrowRight');
    await menuItem('子包').click();
    assert.equal(await page.getByLabel('目标位置').textContent(), 'main / cn.coostack');
    await page.getByLabel('子包名').fill('sibling');
    await page.getByRole('button', { name: '创建', exact: true }).click();
    await row('sibling').waitFor();
    assert.equal(await row('sibling').getAttribute('aria-selected'), 'true');
    assert.deepEqual(await fs.readdir(path.join(projectDir, '..', 'sibling')), []);
    const wave = row('Wave');
    await wave.click({ button: 'right' });
    for (const name of ['新建', '重命名', '删除', '复制', '粘贴']) await menuItem(name).waitFor();
    assert.equal(await menuItem('粘贴').isEnabled(), false);
    await menuItem('新建').press('ArrowRight');
    await menuItem('子包').waitFor();
    assert.equal(await menuItem('子包').evaluate((element) => element === document.activeElement), true);
    await menuItem('子包').press('Escape');
    await menuItem('新建').press('Escape');
    assert.equal(await wave.evaluate((element) => element === document.activeElement), true);

    await wave.press('Control+c');
    await wave.press('Shift+F10');
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[role="menuitem"]')].some((button) => button.textContent.trim() === '粘贴' && !button.disabled));
    await menuItem('新建').press('Escape');
    await wave.press('Control+v');
    const naming = page.getByRole('dialog', { name: '命名项目副本' });
    await naming.getByLabel('项目名称').fill('Wave');
    await naming.getByRole('button', { name: '确定' }).click();
    await naming.getByRole('alert').filter({ hasText: '已有同名项目' }).waitFor();
    await naming.getByLabel('项目名称').fill('WaveCopy');
    await naming.getByRole('button', { name: '确定' }).click();
    const copy = row('WaveCopy');
    await copy.waitFor();
    await copy.click();
    await page.waitForURL((url) => url.pathname === '/generator');
    await copy.click({ button: 'right' });
    await menuItem('重命名').click();
    await page.getByLabel('项目名称').fill('RenamedWave');
    await page.getByRole('button', { name: '确定', exact: true }).click();
    const renamed = row('RenamedWave');
    await renamed.waitFor();
    await page.waitForURL((url) => url.pathname === '/generator');
    const renamedFile = path.join(projectDir, 'RenamedWave.cpe');
    assert.equal(JSON.parse(await fs.readFile(renamedFile, 'utf8')).kotlin.className, 'RenamedWave');
    await assert.rejects(fs.stat(path.join(projectDir, 'WaveCopy.cpe')), { code: 'ENOENT' });

    await renamed.press('Delete');
    const deletion = page.getByRole('dialog', { name: '删除项目' });
    await deletion.getByRole('button', { name: '取消' }).click();
    await deletion.waitFor({ state: 'hidden' });
    const activeUrl = page.url();
    await wave.click();
    await page.waitForURL((url) => url.href !== activeUrl);
    assert.equal(JSON.parse(await fs.readFile(renamedFile, 'utf8')).emitters.length, 2, 'Tree Delete does not delete an emitter');
    const waveUrl = page.url();
    await renamed.click();
    await page.waitForURL((url) => url.href !== waveUrl && url.pathname === '/generator');
    await page.waitForFunction(() => !document.querySelector('button[aria-label="刷新项目树"]')?.disabled);
    assert.equal(await renamed.evaluate((element) => document.activeElement === element), true, 'Clicking a project keeps tree focus');
    await page.keyboard.press('Delete');
    await deletion.getByRole('button', { name: '删除', exact: true }).click();
    await renamed.waitFor({ state: 'detached' });
    await page.waitForURL('**/project-workspace');

    await row('fire').click({ button: 'right' });
    await menuItem('粘贴').click();
    await page.locator('.kind-file.selected').filter({ hasText: 'Wave' }).waitFor();
    const crossPackage = path.join(projectDir, 'fire', 'Wave.cpe');
    assert.equal(JSON.parse(await fs.readFile(crossPackage, 'utf8')).kotlin.packageName, `${packageName}.fire`);
    assert.equal(await naming.count(), 0);

    await row('shared').press('Control+v');
    const crossModule = path.join(root, 'particle-tools', 'shared', ...packageName.split('.'), 'Wave.cpe');
    const sharedRow = page.locator('.kind-file.selected').filter({ hasText: 'Wave' });
    await page.waitForFunction(() => document.querySelector('.kind-file.selected')?.title.includes('\\shared\\'));
    assert.equal(JSON.parse(await fs.readFile(crossModule, 'utf8')).kotlin.packageName, packageName);
    assert.equal(await naming.count(), 0);
    assert.equal(await fs.readFile(exported, 'utf8'), kotlin);
    await assert.rejects(fs.stat(renamedFile), { code: 'ENOENT' });

    await sharedRow.click({ button: 'right' });
    await menuItem('删除').click();
    await deletion.getByRole('button', { name: '删除', exact: true }).click();
    await assert.doesNotReject(() => sharedRow.waitFor({ state: 'detached' }));
    await assert.rejects(fs.stat(crossModule), { code: 'ENOENT' });

    const fire = row('fire');
    await fire.press('Control+c');
    await page.waitForFunction(() => !document.querySelector('button[aria-label="刷新项目树"]')?.disabled);
    await row('effects').first().press('Control+v');
    const packageNaming = page.getByRole('dialog', { name: '命名包副本' });
    await packageNaming.getByLabel('包名').fill('fireCopy');
    await packageNaming.getByRole('button', { name: '确定' }).click();
    await row('fireCopy').waitFor();
    const copiedEmitter = path.join(projectDir, 'fireCopy', 'Wave.cpe');
    assert.equal(JSON.parse(await fs.readFile(copiedEmitter, 'utf8')).kotlin.packageName, `${packageName}.fireCopy`);

    await fire.click({ button: 'right' });
    await menuItem('复制').click();
    await page.waitForFunction(() => !document.querySelector('button[aria-label="刷新项目树"]')?.disabled);
    await row('shared').click({ button: 'right' });
    await menuItem('粘贴').click();
    await page.locator('.kind-package.selected').filter({ hasText: 'fire' }).waitFor();
    const crossModulePackage = path.join(path.dirname(crossModule), 'fire');
    assert.equal(JSON.parse(await fs.readFile(path.join(crossModulePackage, 'Wave.cpe'), 'utf8')).kotlin.packageName,
      `${packageName}.fire`);
    assert.ok((await fs.stat(path.join(crossModulePackage, 'nested', 'NestedDots.cpb'))).isFile());
    assert.equal(await packageNaming.count(), 0);

    const mainFire = row('fire').first();
    if (await mainFire.getAttribute('aria-expanded') !== 'true') await mainFire.click();
    await row('nested').first().click();
    await row('NestedDots').click();
    await page.waitForURL((url) => url.pathname === '/pointsbuilder');
    await page.waitForFunction(() => document.querySelector('.editor-page-frame')?.contentDocument
      ?.documentElement?.dataset.editorReady === 'true');
    const keptCode = `package ${nestedPackage}\n\nfun NestedDots() = Unit\n`;
    const keptFile = await exportWorkspaceKotlin(nestedProject, keptCode);
    await mainFire.press('Delete');
    const packageDeletion = page.getByRole('dialog', { name: '删除包' });
    await packageDeletion.getByRole('button', { name: '删除', exact: true }).click();
    await page.waitForURL('**/project-workspace');
    await page.waitForFunction(() => !document.querySelector('button[aria-label="刷新项目树"]')?.disabled);
    assert.equal(await row('fire').count(), 1, 'The original package is hidden; the other module is untouched');
    await assert.rejects(fs.stat(nestedProject), { code: 'ENOENT' });
    await assert.rejects(fs.stat(crossPackage), { code: 'ENOENT' });
    assert.equal(await fs.readFile(keptFile, 'utf8'), keptCode);
    assert.ok((await fs.stat(copiedEmitter)).isFile());
    const exportPackage = async () => {
      await row('fireCopy').click({ button: 'right' });
      await menuItem('导出包内所有项目为 Kotlin').click();
    };
    const summary = page.locator('.batch-summary');
    await exportPackage();
    await summary.getByText('已导出 2 · 跳过 0 · 失败 0').waitFor();
    const copySource = path.join(path.dirname(exported), 'fireCopy');
    const targets = [path.join(copySource, 'Wave.kt'), path.join(copySource, 'nested', 'NestedDots.kt')];
    for (const file of targets) await fs.writeFile(file, '// keep');
    await exportPackage();
    const overwrite = page.getByRole('dialog', { name: '覆盖已有的 Kotlin 文件？' });
    await overwrite.getByText(targets[0], { exact: true }).waitFor();
    const buttons = await overwrite.getByRole('button').evaluateAll(items => items.map(button => ({
      label: button.textContent, x: button.getBoundingClientRect().x, color: getComputedStyle(button).color.match(/\d+/g).map(Number)
    })));
    assert.deepEqual(buttons.map(b => b.label), ['取消', '取消所有', '覆盖一次', '覆盖所有']);
    assert.ok(Math.max(...buttons.slice(0, 2).map(b => b.x)) < Math.min(...buttons.slice(2).map(b => b.x)));
    assert.ok(buttons.every(({ color: [r, g] }, index) => index < 2 ? r > g : g > r));
    await overwrite.getByRole('button', { name: '取消', exact: true }).click();
    await overwrite.getByText(targets[1], { exact: true }).waitFor();
    await overwrite.getByRole('button', { name: '取消所有', exact: true }).click();
    await summary.getByText('导出已停止').waitFor();
    for (const file of targets) assert.equal(await fs.readFile(file, 'utf8'), '// keep');
    await exportPackage();
    await overwrite.getByRole('button', { name: '覆盖所有', exact: true }).click();
    await summary.getByText('已导出 2 · 跳过 0 · 失败 0').waitFor();
    for (const file of targets) assert.match(await fs.readFile(file, 'utf8'), /^package cn\.coostack\.effects\.fireCopy/);
    assert.equal(await fs.readFile(exported, 'utf8'), kotlin);
    assert.equal(await fs.readFile(keptFile, 'utf8'), keptCode);
    if (await row('fireCopy').getAttribute('aria-expanded') !== 'true') await row('fireCopy').click();
    const oldWave = page.locator('.kind-file').filter({ hasText: /^Wave$/ }).and(page.getByTitle(`Emitter · ${copiedEmitter}`, { exact: true }));
    await oldWave.click();
    await page.waitForURL(url => url.pathname === '/generator');
    const oldCode = await fs.readFile(targets[0], 'utf8');
    await oldWave.dragTo(row('sibling'));
    const moved = path.join(projectDir, '..', 'sibling', 'Wave.cpe');
    await page.waitForFunction(file => document.querySelector('.kind-file.open-file')?.title.endsWith(file), moved);
    assert.equal(JSON.parse(await fs.readFile(moved, 'utf8')).kotlin.packageName, 'cn.coostack.sibling');
    await assert.rejects(fs.stat(copiedEmitter), { code: 'ENOENT' });
    assert.equal(await fs.readFile(targets[0], 'utf8'), oldCode);
    await assert.rejects(fs.stat(path.join(path.dirname(exported), '..', 'sibling', 'Wave.kt')), { code: 'ENOENT' });

    const [a, b, c] = ['BatchA', 'BatchB', 'BatchC'].map(row);
    const selected = () => page.locator('.kind-file[aria-selected="true"] .tree-label').allTextContents();
    await c.click();
    await a.click({ modifiers: ['Shift'] });
    await page.waitForFunction(() => document.querySelector('.kind-file.open-file')?.textContent.trim() === 'BatchC');
    assert.deepEqual(await selected(), ['BatchA', 'BatchB', 'BatchC']);
    await b.click({ modifiers: ['Control'] });
    assert.deepEqual(await selected(), ['BatchA', 'BatchC']);
    await b.click({ modifiers: ['Control'] });
    assert.deepEqual(await selected(), ['BatchA', 'BatchB', 'BatchC']);
    await a.click();
    await c.click({ modifiers: ['Shift'] });
    assert.deepEqual(await selected(), ['BatchA', 'BatchB', 'BatchC']);
    await b.click({ modifiers: ['Control'] });
    await page.waitForFunction(() => document.querySelector('.kind-file.open-file')?.textContent.trim() === 'BatchA');
    await a.click({ button: 'right' });
    await menuItem('导出选中的 2 个项目为 Kotlin').click();
    await page.waitForFunction(() => !document.querySelector('button[aria-label="刷新项目树"]').disabled);
    for (const name of ['BatchA', 'BatchC']) assert.ok((await fs.stat(path.join(path.dirname(exported), `${name}.kt`))).isFile());
    await assert.rejects(fs.stat(path.join(path.dirname(exported), 'BatchB.kt')), { code: 'ENOENT' });

    const mainWave = page.getByTitle(`Emitter · ${original}`, { exact: true });
    await mainWave.click({ modifiers: ['Control'] });
    await c.dragTo(row('sibling'));
    await page.getByRole('alert').filter({ hasText: '同名项目：Wave' }).waitFor();
    for (const file of batchFiles) assert.ok((await fs.stat(file)).isFile());
    await mainWave.click({ modifiers: ['Control'] });
    await c.dragTo(row('sibling'));
    const siblingDir = path.dirname(moved);
    await page.waitForFunction(dir => document.querySelector('.kind-file.open-file')?.title.endsWith(dir), path.join(siblingDir, 'BatchA.cpe'));
    await page.waitForFunction(() => document.querySelectorAll('.kind-file.selected').length === 2);
    assert.deepEqual(await selected(), ['BatchA', 'BatchC']);
    assert.ok((await fs.stat(batchFiles[1])).isFile());
    await assert.rejects(fs.stat(batchFiles[0]), { code: 'ENOENT' });
    await assert.rejects(fs.stat(batchFiles[2]), { code: 'ENOENT' });

    await c.click({ button: 'right' });
    await menuItem('移动到包…').click();
    const moveDialog = page.getByRole('dialog', { name: '移动 2 个项目到包' });
    await moveDialog.getByRole('button', { name: `main / ${packageName}`, exact: true }).click();
    await moveDialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelectorAll('.kind-file.selected').length === 2);
    await a.press('Delete');
    await deletion.getByText('删除选中的 2 个项目？', { exact: false }).waitFor();
    await deletion.getByRole('button', { name: '取消' }).click();
    for (const file of batchFiles) assert.ok((await fs.stat(file)).isFile());
    await c.click({ button: 'right' });
    await menuItem('删除选中的 2 个项目').click();
    await deletion.getByRole('button', { name: '删除', exact: true }).click();
    await c.waitFor({ state: 'detached' });
    await assert.rejects(fs.stat(batchFiles[0]), { code: 'ENOENT' });
    await assert.rejects(fs.stat(batchFiles[2]), { code: 'ENOENT' });
    assert.ok((await fs.stat(batchFiles[1])).isFile());
    await page.waitForURL('**/project-workspace');
    assert.deepEqual(errors, []);
    console.log('PASS desktop project and package actions, range/toggle selection, selected export, move and delete.');
  } finally {
    await app?.close();
    assert.equal(path.dirname(path.resolve(temporary)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(temporary).startsWith('coo-project-actions-'));
    await fs.rm(temporary, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
