import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

// Check only the archived sources. No active editor registration is required.
const read = relative => readFile(new URL(`../src/${relative}`, import.meta.url), 'utf8');

test('the shader builder prefers the shared store over its settings blob', async () => {
  /*
   * Shader kept a second copy of the theme inside sb_settings_v1 and that copy
   * won on load (`theme: saved?.theme || themeSaved`), so this tool ignored the
   * global choice entirely.
   */
  const source = await read('modules/shaderbuilder/editor/settings.ts');
  assert.match(source, /const theme = themeSaved \|\| saved\?\.theme \|\| DEFAULT_SETTINGS\.theme;/);
  assert.doesNotMatch(source, /theme: saved\?\.theme \|\| themeSaved/);
});

test('the shader builder shares theme IDs, storage and shell notifications', async () => {
  const constants = await read('modules/shaderbuilder/editor/constants.ts');
  const settings = await read('modules/shaderbuilder/editor/settings.ts');
  assert.doesNotMatch(constants, /"sb_theme_v1"/);
  assert.match(constants, /APP_THEME_KEY/);
  assert.match(settings, /theme\/editor\/app-theme\.ts/);
  assert.match(settings, /watchAppTheme\(/);
  assert.match(settings, /coo-legacy-theme/);
  for (const source of [constants, settings]) {
    assert.doesNotMatch(source, /(?:const|let|var)\s+THEMES\s*=/);
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /["'](?:dark|light)-[23]["']/);
  }
});

test('the TypeScript editor installs the glass surface and exposes both sliders', async () => {
  const files = await readdir(new URL('../src/modules/shaderbuilder/editor/', import.meta.url), { recursive: true });
  assert.ok(files.some(file => file.endsWith('.ts')));
  assert.deepEqual(files.filter(file => /\.(?:js|mjs|cjs)$/.test(file)), []);
  const entry = await read('modules/shaderbuilder/editor/shader.entry.ts');
  assert.match(entry, /theme\/editor\/glass-surface\.ts/);
  assert.match(entry, /installGlassSurface\(\)/);
  const template = await read('pages/shaderbuilder/ShaderEditor.vue');
  assert.match(template, /data-glass-pref="blur"/);
  assert.match(template, /data-glass-pref="frost"/);
  assert.match(template, /class="[^"]*glass-pref-row/);
  assert.doesNotMatch(template, /minecraft-theme\.css|data-mc-theme/);
});

test('the shader preview exposes explicit camera alignment', async () => {
  const shaderPreviewSource = await read('components/ShaderPreviewPanel.vue');
  assert.match(shaderPreviewSource, /function alignCameraToPoints\(\)/);
  assert.match(shaderPreviewSource, /defineExpose\(\{ resetCamera, alignCameraToPoints, toggleFullscreen \}\)/);
});
