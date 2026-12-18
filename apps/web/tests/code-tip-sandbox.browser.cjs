const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_sandbox.cjs'));
const { chromium } = runtime('playwright');
const output = path.resolve(__dirname, '../../../test-results/code-tip-sandbox');

(async () => {
  const { build } = await import('vite');
  const { compileSandboxSource, codeTipSandboxPlugin } = await import('../scripts/code-tip-sandbox.ts');
  const development = await compileSandboxSource();
  const bundle = await build({
    configFile: false, logLevel: 'silent', plugins: [codeTipSandboxPlugin()],
    build: {
      write: false, minify: true,
      rollupOptions: {
        input: 'virtual:code-tip-sandbox-source', preserveEntrySignatures: 'strict',
        output: { format: 'es' },
      },
    },
  });
  const chunk = bundle.output.find(item => item.type === 'chunk' && item.isEntry);
  assert.ok(chunk);
  const { default: production } = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`);
  const browser = await chromium.launch({ headless: true, channel: process.env.COO_BROWSER_CHANNEL || 'msedge' });
  const report = [];
  try {
    for (const [mode, source] of Object.entries({ development, production })) {
      const page = await browser.newPage();
      await page.setContent('<!doctype html><body></body>');
      const result = await page.evaluate(async source => {
        const channel = 'typed-sandbox-browser';
        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        const messages = [];
        const listener = event => {
          if (event.source === iframe.contentWindow && event.data?.channel === channel) {
            messages.push({ origin: event.origin, ...event.data });
          }
        };
        window.addEventListener('message', listener);
        iframe.srcdoc = `<html><body><script data-channel="${channel}">${source.replace(/<\/script/gi, '<\\/script')}<\/script></body></html>`;
        document.body.append(iframe);
        const waitFor = async predicate => {
          const start = Date.now();
          while (!messages.some(predicate)) {
            if (Date.now() - start > 10000) throw new Error('Sandbox message timeout');
            await new Promise(resolve => setTimeout(resolve, 20));
          }
        };
        const run = code => iframe.contentWindow.postMessage({ channel, type: 'code-tip:run', code }, '*');
        try {
          await waitFor(message => message.type === 'sandbox-ready');
          run('console.log("BROWSER_OK", toolkit.sum(2,3), await magicBolt("abc", {retries:2,timeoutMs:0}));');
          await waitFor(message => message.type === 'run-success');
          run('throw new Error("SANDBOX_RUNTIME_ERROR");');
          await waitFor(message => message.type === 'runtime-error' && message.payload.message === 'SANDBOX_RUNTIME_ERROR');
          run('const = ;');
          await waitFor(message => message.type === 'runtime-error' && /Unexpected token/.test(message.payload.message));
          return {
            messages, sandbox: iframe.getAttribute('sandbox'),
            parentToolkitLeaked: 'toolkit' in window,
            parentMagicBoltLeaked: 'magicBolt' in window,
          };
        } finally {
          window.removeEventListener('message', listener);
          iframe.remove();
        }
      }, source);
      assert.equal(result.sandbox, 'allow-scripts');
      assert.equal(result.parentToolkitLeaked, false);
      assert.equal(result.parentMagicBoltLeaked, false);
      assert.ok(result.messages.every(message => message.origin === 'null'), 'iframe keeps its opaque origin');
      assert.ok(result.messages.some(message => message.type === 'console' && message.payload.args.join(' ') === 'BROWSER_OK 5 5'));
      assert.ok(result.messages.some(message => message.type === 'run-fail'));
      report.push({ mode, passed: true, ...result });
      console.log(`PASS ${mode}: typed sandbox bootstrap, async execution, console, errors and opaque-origin isolation`);
      await page.close();
    }
  } finally {
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
