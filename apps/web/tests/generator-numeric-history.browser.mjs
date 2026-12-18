import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createProjectPayload } from '../src/modules/projects/project-types.js';

const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 }
});
let browser;
try {
  await server.listen();
  browser = await runtime('playwright').chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(url => url.pathname.startsWith('/api/projects'), route => route.abort());
  const payload = createProjectPayload('generator', 'Numeric history');
  await page.addInitScript(record => localStorage.setItem('blogs_local_projects_v1', JSON.stringify([record])),
    { id: 'numeric-history', tool: 'generator', name: 'Numeric history', payload });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/generator?projectId=numeric-history`);

  const field = page.getByRole('spinbutton', { name: '预览 Tick/秒', exact: true });
  const undo = page.getByRole('button', { name: '撤销', exact: true });
  const redo = page.getByRole('button', { name: '重做', exact: true });
  await field.waitFor();
  const original = Number(await field.inputValue());
  const expectValue = async value => assert.equal(Number(await field.inputValue()), value);
  const drag = async pixels => {
    const bounds = await field.locator('xpath=following-sibling::*[1]').boundingBox();
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - pixels, { steps: 3 });
    return { x, y };
  };

  await drag(7);
  await expectValue(original + 7);
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expectValue(original);
  await undo.click();
  await expectValue(original);

  const start = await drag(4);
  await expectValue(original + 4);
  await page.waitForTimeout(500);
  await page.mouse.move(start.x, start.y - 8);
  await expectValue(original + 8);
  await page.mouse.up();
  await undo.click();
  await expectValue(original);

  await drag(5);
  await expectValue(original + 5);
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expectValue(original);
  await redo.click();
  await expectValue(original + 8);
  assert.deepEqual(errors, []);
  console.log('PASS: held numeric previews cancel without undo history, preserve redo, and commit as one undo step');
} finally {
  await browser?.close();
  await server.close();
}
