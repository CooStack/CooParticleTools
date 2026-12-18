const assert = require('node:assert/strict');
const { mkdtemp, readFile, mkdir, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createServer } = require('node:http');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

(async () => {
  const { build } = await import('vite');
  const { default: vue } = await import('@vitejs/plugin-vue');
  const web = path.resolve(__dirname, '..');
  const temporary = await mkdtemp(path.join(tmpdir(), 'coo-tree-icons-'));
  const names = ['plus', 'circle-dot', 'waypoints', 'copy', 'trash', 'move', 'repeat', 'minus', 'maximize'];
  const css = await readFile(path.join(web, 'public/editors/assets/composition_builder/css/style.css'), 'utf8');
  const maskRule = css.match(/\.tree-icon\s*\{[^}]+\}/)?.[0];
  assert.ok(maskRule, 'use the actual tree icon mask CSS');
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    for (const base of ['/', '/nested/tools/']) {
      const output = path.join(temporary, base === '/' ? 'root' : 'nested');
      const result = await build({
        configFile: false,
        root: web,
        base,
        publicDir: false,
        plugins: [
          vue(),
          {
            name: 'tree-icon-fixture',
            resolveId(id) {
              if (id === 'tree-icon-fixture' || id === 'tree-icon-fixture.css') return `\0${id}`;
            },
            load(id) {
              if (id === '\0tree-icon-fixture.css') {
                return `${maskRule}\nbody { background: white; } .fixture { display: flex; gap: 16px; padding: 16px; color: rgb(255, 0, 255); }`;
              }
              if (id === '\0tree-icon-fixture') {
                const icon = path.join(web, 'src/components/composition/TreeIcon.vue').replaceAll('\\', '/');
                return `import { createApp, h } from 'vue';
                  import TreeIcon from ${JSON.stringify(icon)};
                  import 'tree-icon-fixture.css';
                  createApp({ render: () => h('div', { class: 'fixture' },
                    ${JSON.stringify(names)}.map(name => h(TreeIcon, { name }))) }).mount('#app');`;
              }
            }
          }
        ],
        build: { outDir: output, emptyOutDir: true, rollupOptions: { input: 'tree-icon-fixture' } }
      });
      const entry = result.output.find(item => item.type === 'chunk' && item.isEntry);
      const styles = result.output.filter(item => item.type === 'asset' && item.fileName.endsWith('.css'));
      assert.ok(entry);
      assert.ok(styles.length);
      const failures = [];
      const requests = [];
      const server = createServer(async (request, response) => {
        try {
          const pathname = new URL(request.url, 'http://localhost').pathname;
          assert.ok(pathname.startsWith(base));
          const relative = pathname.slice(base.length);
          if (relative === 'editors/composition_builder.html') {
            response.setHeader('content-type', 'text/html');
            response.end(`<!doctype html><html><head>${styles.map(style =>
              `<link rel="stylesheet" href="${base}${style.fileName}">`).join('')}</head><body>
              <div id="app"></div><script type="module" src="${base}${entry.fileName}"></script></body></html>`);
            return;
          }
          const asset = relative.startsWith('editors/assets/')
            ? path.join(web, 'public', relative) : path.join(output, relative);
          response.setHeader('content-type', relative.endsWith('.svg') ? 'image/svg+xml'
            : relative.endsWith('.css') ? 'text/css' : 'text/javascript');
          response.end(await readFile(asset));
        } catch {
          response.statusCode = 404;
          response.end();
        }
      });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      const origin = `http://127.0.0.1:${server.address().port}`;
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      page.on('pageerror', error => failures.push(error.message));
      page.on('response', response => {
        if (response.url().endsWith('.svg')) requests.push({ url: response.url(), status: response.status() });
      });
      try {
        await page.goto(`${origin}${base}editors/composition_builder.html`, { waitUntil: 'networkidle' });
        const icons = page.locator('.tree-icon');
        assert.equal(await icons.count(), names.length);
        for (let index = 0; index < names.length; index++) {
          const expected = `${origin}${base}editors/assets/shared/icons/lucide/${names[index]}.svg`;
          assert.equal(await icons.nth(index).evaluate(element => getComputedStyle(element).maskImage), `url("${expected}")`);
          assert.ok(requests.some(request => request.url === expected && request.status === 200), expected);
          const pixels = await icons.nth(index).screenshot();
          const colored = await page.evaluate(async bytes => {
            const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
            const canvas = document.createElement('canvas');
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const context = canvas.getContext('2d');
            context.drawImage(bitmap, 0, 0);
            const values = context.getImageData(0, 0, canvas.width, canvas.height).data;
            let count = 0;
            for (let i = 0; i < values.length; i += 4) {
              if (values[i] > 180 && values[i + 1] < 180 && values[i + 2] > 180) count++;
            }
            bitmap.close();
            return count;
          }, [...pixels]);
          assert.ok(colored > 4, `${base}${names[index]} mask must paint visible pixels, got ${colored}`);
        }
        assert.deepEqual(failures, []);
        const screenshots = path.join(web, '../../test-results/composition-tree-icons');
        await mkdir(screenshots, { recursive: true });
        await page.screenshot({ path: path.join(screenshots, base === '/' ? 'root.png' : 'nested.png') });
        console.log(`${base}: ${names.length} production mask URLs returned 200 and painted nonblank pixels`);
      } finally {
        await page.close();
        await new Promise(resolve => server.close(resolve));
      }
    }
  } finally {
    await browser.close();
    assert.equal(path.dirname(path.resolve(temporary)), path.resolve(tmpdir()));
    assert.ok(path.basename(temporary).startsWith('coo-tree-icons-'));
    await rm(temporary, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
