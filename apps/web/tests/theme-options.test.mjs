import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { documentShell, readDocumentTemplate } from './editor-migration-helpers.mjs';
import {
  GENERATOR_THEME_OPTIONS,
  normalizeGeneratorProject
} from '../src/modules/generator/defaults.js';
import { normalizeWorkbenchTheme } from '../src/modules/composition/editor/theme.ts';
import { THEME_IDS } from '../src/modules/theme/options.js';

test('generator exposes the same theme families and modes as the shell', () => {
  assert.deepEqual(
    GENERATOR_THEME_OPTIONS.map((theme) => theme.id),
    THEME_IDS
  );
});

test('both project normalizers preserve new themes and migrate retired IDs by mode', () => {
  for (const [theme, expected] of [
    ...THEME_IDS.map(id => [id, id]),
    ['light-1', 'glass-light'], ['glass-light-violet', 'glass-light'],
    ['dark-1', 'glass-dark'], ['glass-dark-blue', 'glass-dark'], ['unknown', 'glass-light']
  ]) {
    assert.equal(normalizeGeneratorProject({ settings: { theme } }).settings.theme, expected);
    assert.equal(normalizeWorkbenchTheme(theme), expected);
  }
});

test('every themed document loads the shared theme stylesheets', async () => {
  const pages = [
    'bezier.html',
    'composition_builder.html',
    'composition_pointsbuilder.html',
    'generator.html',
    'pointsbuilder.html',
    'shader_builder.html',
    'assets/composition_builder/bezier_tool.html'
  ];
  for (const page of pages) {
    const html = documentShell(page);
    for (const css of ['glass-theme.css', 'corporate-clean.css', 'macos-vibrancy.css', 'japanese-fresh.css']) {
      assert.ok(html.includes(css), `${page} does not load ${css}`);
    }
  }
  const shell = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  for (const css of ['macos-vibrancy.css', 'japanese-fresh.css']) {
    assert.ok(shell.includes(css), `the app shell does not load ${css}`);
  }
});

test('the pixel skin is gone and no page still links it', async () => {
  const pages = [
    'bezier.html',
    'composition_builder.html',
    'composition_pointsbuilder.html',
    'generator.html',
    'pointsbuilder.html',
    'shader_builder.html',
    'assets/composition_builder/bezier_tool.html'
  ];
  for (const page of pages) {
    const html = documentShell(page) + await readDocumentTemplate(page);
    assert.doesNotMatch(html, /minecraft-theme\.css/, `${page} still links the pixel skin`);
    assert.doesNotMatch(html, /data-mc-theme/, `${page} still sets data-mc-theme`);
  }
});

test('composition Bezier tool inherits the active workbench theme', async () => {
  const [mainSource, toolSource] = await Promise.all([
    readFile(
      new URL('../src/modules/composition/editor/main.ts', import.meta.url),
      'utf8'
    ),
    readFile(
      new URL('../src/modules/composition/bezier/useCompositionBezier.ts', import.meta.url),
      'utf8'
    )
  ]);

  assert.match(mainSource, /theme:\s*normalizeWorkbenchTheme\(this\.state\.settings\.theme\)/);
  assert.match(toolSource, /document\.body\.setAttribute\('data-theme', parsed\.theme\)/);
  assert.match(toolSource, /document\.body\.setAttribute\('data-theme', previousTheme\)/);
});
