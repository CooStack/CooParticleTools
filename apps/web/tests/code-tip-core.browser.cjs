const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_core.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';
const output = path.resolve(__dirname, '../../../test-results/code-tip-core-isolated');

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: process.env.COO_BROWSER_CHANNEL || 'msedge' });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/__code_tip_core_test__', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body><div id="editor" style="height:500px"></div><div id="preview"></div></body></html>',
    }));
    await page.goto(`${base}/__code_tip_core_test__`);
    const result = await page.evaluate(async () => {
      const { loadMonaco } = await import('/src/modules/code-tip/monacoLoader.ts');
      const { createEditorCore } = await import('/src/modules/code-tip/editorCore.ts');
      const { createLanguageService } = await import('/src/modules/code-tip/languageJsTs.ts');
      const { createCompiler } = await import('/src/modules/code-tip/compiler.ts');
      const { createPreviewSandbox } = await import('/src/modules/code-tip/preview.ts');
      const monaco = await loadMonaco();
      const core = createEditorCore({
        monaco, mount: document.querySelector('#editor'), language: 'typescript',
        initialCode: 'const answer: number = 42; console.log("CORE_OK", answer);',
      });
      const language = createLanguageService({ monaco, model: core.model, language: 'typescript' });
      language.setExtraLibs('test', [{ id: 'test', name: 'core.d.ts', content: 'declare const coreValue: number;' }]);
      language.setExtraLibs('test', [{ id: 'test', name: 'core.d.ts', content: 'declare const coreValue: number;' }]);
      const extraLibs = Object.values(monaco.languages.typescript.typescriptDefaults.getExtraLibs())
        .some(lib => lib.content === 'declare const coreValue: number;');
      const compiler = createCompiler();
      const messages = [];
      const preview = createPreviewSandbox({
        mount: document.querySelector('#preview'), onMessage: message => messages.push(message),
      });
      const waitFor = async condition => {
        const start = Date.now();
        while (!condition()) {
          if (Date.now() - start > 20000) throw new Error('Core browser check timed out');
          await new Promise(resolve => setTimeout(resolve, 30));
        }
      };
      try {
        const compiled = await compiler.compile({ language: 'typescript', code: core.editor.getValue(), sourceMap: true });
        await preview.run(compiled.code);
        await waitFor(() => messages.some(message => message.type === 'run-success'));
        const malformed = await compiler.compile({ language: 'typescript', code: 'const = ;' });
        core.editor.setValue('const wrong: number = "text";');
        let diagnostics = [];
        language.observeDiagnostics(value => { diagnostics = value; });
        await waitFor(() => diagnostics.some(problem => problem.severity === 'error'));
        const capture = {
          extraLibs, compiled: compiled.code, sourceMap: Boolean(compiled.sourcemap),
          compileErrors: compiled.errors.length, malformedErrors: malformed.errors.length,
          console: messages.filter(message => message.type === 'console').map(message => message.payload.args),
          diagnosticCodes: diagnostics.map(problem => problem.code),
          sandbox: preview.iframe.getAttribute('sandbox'),
        };
        const originalLayout = core.editor.layout.bind(core.editor);
        let layouts = 0;
        core.editor.layout = (...args) => { layouts++; originalLayout(...args); };
        core.editor.dispose();
        document.fonts.dispatchEvent(new Event('loadingdone'));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        capture.layoutsAfterEditorDispose = layouts;
        return capture;
      } finally {
        preview.dispose();
        compiler.dispose();
        language.dispose();
        language.dispose();
        core.dispose();
        core.dispose();
      }
    });
    assert.equal(result.extraLibs, true);
    assert.equal(result.compileErrors, 0);
    assert.equal(result.sourceMap, true);
    assert.ok(result.malformedErrors > 0);
    assert.ok(result.console.some(args => args.join(' ') === 'CORE_OK 42'));
    assert.ok(result.diagnosticCodes.includes('2322') || result.diagnosticCodes.includes(2322));
    assert.equal(result.sandbox, 'allow-scripts');
    assert.equal(result.layoutsAfterEditorDispose, 0);
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ ...result, errors }, null, 2));
    console.log('PASS real Monaco CDN, stable extra libs, semantic diagnostics, classic worker compile, sandbox execution and disposal');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
