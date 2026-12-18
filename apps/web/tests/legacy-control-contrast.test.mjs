import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { documentShell } from './editor-migration-helpers.mjs';

const read = (file) => readFile(new URL(file, import.meta.url), 'utf8');

test('non-Emitter project editors load the shared contrast rules after material and control styles', async () => {
  for (const file of ['composition_builder', 'pointsbuilder', 'composition_pointsbuilder', 'shader_builder']) {
    const html = documentShell(`${file}.html`);
    const contrast = html.indexOf('shared/css/control-contrast.css');
    assert.ok(html.includes('shared/css/glass-theme.css'));
    assert.ok(html.includes('shared/css/custom-select.css'));
    assert.ok(contrast > html.indexOf('shared/css/glass-theme.css'));
    assert.ok(contrast > html.indexOf('shared/css/custom-select.css'));
  }
  for (const file of ['bezier', 'generator']) {
    assert.doesNotMatch(documentShell(`${file}.html`), /control-contrast\.css/);
  }
});

test('semantic button states keep fill and foreground paired', async () => {
  const css = await read('../public/editors/assets/shared/css/control-contrast.css');
  assert.match(css, /:hover\s*\{\s*background: var\(--accent\);\s*color: var\(--accent-ink\);/);
  assert.match(css, /:hover\s*\{\s*background: var\(--danger\);\s*color: var\(--danger-ink\);/);
  assert.match(css, /:focus-visible/);
  assert.doesNotMatch(css, /!important/);
});

test('secondary text uses opaque colors on all opted-in theme families', async () => {
  for (const file of ['glass-theme.css', 'corporate-clean.css']) {
    const css = await read(`../public/editors/assets/shared/css/${file}`);
    const values = [...css.matchAll(/--muted2?:\s*([^;]+);/g)].map((match) => match[1]);
    assert.equal(values.length, 4);
    values.forEach((color) => assert.match(color, /^#[0-9a-f]{6}$/));
  }
});
