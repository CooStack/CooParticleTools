import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { documentShell, readDocumentTemplate } from './editor-migration-helpers.mjs';
import {
  DEFAULT_GLASS_SURFACE,
  GLASS_SURFACE_KEY,
  GLASS_SURFACE_LIMITS,
  normalizeGlassSurface
} from '../src/modules/theme/editor/glass-surface.ts';

const read = (relative) => readFile(new URL(relative, import.meta.url), 'utf8');
const readGlassCss = () => read('../public/editors/assets/shared/css/glass-theme.css');

const LEGACY_PAGES = [
  'composition_builder.html',
  'composition_pointsbuilder.html',
  'generator.html',
  'pointsbuilder.html',
  'shader_builder.html'
];

const PAGE_ENTRIES = [
  'composition/editor/composition.entry.ts',
  'pointsbuilder/editor/composition.entry.ts',
  'generator/editor/generator.entry.ts',
  'pointsbuilder/editor/pointsbuilder.entry.ts',
  'shaderbuilder/editor/shader.entry.ts'
];

/**
 * Strips CSS comments, so an assertion cannot be fooled by prose that mentions
 * the very declaration it is documenting as removed.
 */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Slices a declaration block by the selector that opens it. */
function ruleFor(css, selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `missing rule for ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('\n}', open);
  assert.ok(open !== -1 && close !== -1, `unterminated rule for ${selector}`);
  return css.slice(open, close);
}

test('blur and frost clamp to their limits and survive junk', () => {
  assert.deepEqual(normalizeGlassSurface(null), DEFAULT_GLASS_SURFACE);
  assert.deepEqual(normalizeGlassSurface('not json'), DEFAULT_GLASS_SURFACE);
  assert.deepEqual(normalizeGlassSurface({}), DEFAULT_GLASS_SURFACE);
  assert.deepEqual(normalizeGlassSurface({ blur: 'x', frost: null }), DEFAULT_GLASS_SURFACE);

  // Out of range in both directions, on both axes.
  assert.deepEqual(normalizeGlassSurface({ blur: -40, frost: -1 }), { blur: 0, frost: 0 });
  assert.deepEqual(normalizeGlassSurface({ blur: 9000, frost: 9000 }), {
    blur: GLASS_SURFACE_LIMITS.blur.max,
    frost: GLASS_SURFACE_LIMITS.frost.max
  });

  // A JSON string is accepted, because that is what localStorage hands back.
  assert.deepEqual(normalizeGlassSurface('{"blur":12,"frost":40}'), { blur: 12, frost: 40 });
  // Partial input keeps the other axis on its default rather than going NaN.
  assert.deepEqual(normalizeGlassSurface({ blur: 12 }), {
    blur: 12,
    frost: DEFAULT_GLASS_SURFACE.frost
  });
});

test('the stylesheet defaults match the module defaults', async () => {
  const css = await readGlassCss();

  /*
   * The stylesheet renders before any script runs, so its @property
   * initial-values are what the first paint uses. If they drifted from the
   * module's defaults, a user who has never touched the sliders would see the
   * glass change the moment the script loaded.
   */
  const blur = ruleFor(css, '@property --cp-glass-blur');
  assert.match(blur, new RegExp(`initial-value:\\s*${DEFAULT_GLASS_SURFACE.blur}px`));

  const frost = ruleFor(css, '@property --cp-glass-frost');
  assert.match(frost, new RegExp(`initial-value:\\s*${DEFAULT_GLASS_SURFACE.frost / 100}`));
});

test('the page backdrop is not on the fixed-attachment slow path', async () => {
  const css = await readGlassCss();
  /*
   * <body> is `overflow: hidden` in every builder, so a fixed attachment bought
   * no visual difference at all while forcing Chromium to re-rasterise a
   * viewport-sized background underneath every backdrop-filter above it.
   */
  assert.doesNotMatch(stripComments(css), /background-attachment:\s*fixed/);
});

test('every tool that can pick a theme can also tune the glass', async () => {
  for (const page of LEGACY_PAGES) {
    const html = await readDocumentTemplate(page);
    assert.match(html, /data-glass-pref="blur"/, `${page} is missing the blur slider`);
    assert.match(html, /data-glass-pref="frost"/, `${page} is missing the frost slider`);
    // Only the acrylic themes expose these controls.
    assert.match(html, /class="[^"]*glass-pref-row/, `${page} slider rows need .glass-pref-row`);
  }

  const css = await readGlassCss();
  assert.match(
    css,
    /\[data-theme\]:not\(\[data-theme\^="glass-"\]\) \.glass-pref-row\s*\{\s*display:\s*none/,
    'the sliders tune the acrylic only'
  );
});

test('every legacy page installs the shared glass runtime', async () => {
  for (const entry of PAGE_ENTRIES) {
    const source = await read(`../src/modules/${entry}`);
    assert.match(source, /theme\/editor\/glass-surface\.ts/, `${entry} should import the shared module`);
    assert.match(source, /installGlassSurface\(\)/, `${entry} should install it`);
  }
});

test('the Vue copy of the store agrees with the legacy one', async () => {
  /*
   * The compatibility runtime and Vue module still expose separate entry points.
   * They must agree, or the same slider would clamp differently across tools.
   */
  const vue = await read('../src/modules/theme/glass-surface.js');

  assert.ok(vue.includes(`'${GLASS_SURFACE_KEY}'`), 'the Vue copy must use the same storage key');
  assert.match(
    vue,
    new RegExp(`blur:\\s*${DEFAULT_GLASS_SURFACE.blur},\\s*frost:\\s*${DEFAULT_GLASS_SURFACE.frost}`),
    'the Vue copy must use the same defaults'
  );
  for (const [axis, { min, max }] of Object.entries(GLASS_SURFACE_LIMITS)) {
    assert.match(
      vue,
      new RegExp(`${axis}:\\s*Object\\.freeze\\(\\{\\s*min:\\s*${min},\\s*max:\\s*${max}\\s*\\}\\)`),
      `the Vue copy must use the same ${axis} limits`
    );
  }

  // The shell is the only document with the Electron bridge, so it is what makes
  // a change made inside a builder iframe survive a restart.
  assert.match(vue, /writePreferences/);
  assert.match(vue, /export async function hydrateGlassSurface/);

  const main = await read('../src/main.js');
  assert.match(main, /applyGlassSurface\(\)/, 'the shell must apply the cached values before paint');
  assert.match(main, /hydrateGlassSurface\(\)/, 'the shell must reconcile with the durable copy');
  assert.match(main, /watchGlassSurface\(\)/, 'the shell must carry iframe changes into the durable store');
});

const SHELL_PAGES = ['../src/pages/WorkbenchPage.vue', '../src/pages/PluginsPage.vue'];

test('the Vue shell only references glass tokens that exist', async () => {
  /*
   * The shell repeats the material in :global() blocks, so a token renamed in
   * glass-theme.css goes stale here silently: an unresolvable var() makes the
   * whole declaration invalid at computed-value time, and the surface simply
   * loses its rim with no error anywhere. That is exactly what happened when the
   * flat --glass-rim-top/side/bottom trio was replaced by the lens stops.
   */
  const defined = new Set(
    [...(await readGlassCss()).matchAll(/(--glass-[a-z0-9-]+)\s*:/g)].map((m) => m[1])
  );

  for (const file of SHELL_PAGES) {
    const referenced = new Set(
      [...(await read(file)).matchAll(/var\((--glass-[a-z0-9-]+)/g)].map((m) => m[1])
    );
    const missing = [...referenced].filter((token) => !defined.has(token));
    assert.deepEqual(missing, [], `${file} references glass tokens that no longer exist`);
  }
});

test('the Vue shell does not blur every button either', async () => {
  // Same compositing cost as in the builders — see the .btn guard above.
  for (const file of SHELL_PAGES) {
    const source = stripComments(await read(file));
    for (const [rule, body] of source.matchAll(/:global\([^{]*button[^{]*\)\s*\{([^}]*)\}/g)) {
      assert.doesNotMatch(body, /backdrop-filter/, `${file} blurs a button: ${rule.slice(0, 60)}`);
    }
  }
});

/* ------------------------------------------------- theme picker / theme sync */

test('no tool keeps its own theme id list', async () => {
  /*
   * points_builder/main.js, shader_builder/constants.js and
   * emitter_generator/settings.js each kept a private THEMES array. They are what
   * let the retired ids survive: the local lists treated dark-2 as valid, so a
   * builder would write it into the shared key and every other tool would read it
   * back as dark-1. One list, in the shared module.
   */
  for (const file of [
    '../src/modules/pointsbuilder/editor/main.ts',
    '../src/modules/shaderbuilder/editor/constants.ts',
    '../src/modules/shaderbuilder/editor/settings.ts',
    '../src/modules/generator/editor/settings.ts'
  ]) {
    const source = await read(file);
    assert.doesNotMatch(
      source,
      /(?:const|let|var)\s+THEMES\s*=/,
      `${file} still defines its own theme list`
    );
    for (const retired of ['dark-2', 'dark-3', 'light-2', 'light-3']) {
      // Comments may name them; declarations may not.
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
      assert.ok(!code.includes(`"${retired}"`) && !code.includes(`'${retired}'`),
        `${file} still references the retired id ${retired}`);
    }
  }
});

test('the two normalizers agree on every input', async () => {
  /*
   * The shell and the builders each have their own copy (public/ cannot import
   * from src/). If they disagree for any input, the tools disagree about what the
   * current theme is — which is exactly the reported sync failure. 'light' used to
   * be such an input: light-1 in a builder, dark-1 in the shell.
   */
  const [{ normalizeTheme, ALL_THEMES }, { normalizeThemeId, THEME_OPTIONS }] = await Promise.all([
    import('../src/modules/theme/editor/app-theme.ts'),
    import('../src/modules/theme/options.js')
  ]);

  assert.deepEqual(
    [...ALL_THEMES],
    THEME_OPTIONS.map((theme) => theme.id),
    'the two copies must list the same themes in the same order'
  );

  const inputs = [
    ...ALL_THEMES,
    'dark', 'light', 'dark-2', 'dark-3', 'light-2', 'light-3', 'light-pink',
    '', '   ', 'nonsense', 'glass-', 'glass-dark-teal', null, undefined
  ];
  for (const input of inputs) {
    assert.equal(
      normalizeTheme(input),
      normalizeThemeId(input),
      `the normalizers disagree on ${JSON.stringify(input)}`
    );
  }
});

test('no tool overrides the global theme with its own saved settings', async () => {
  /*
   * The reported "PointsBuilder 的主题选择器没和现在的主题同步".
   *
   * applySettingsPayload() applied payload.theme unconditionally and wrote it back
   * into the shared key. DEFAULT_SETTINGS_PAYLOAD.theme is "dark-1", so any
   * profile that had saved settings once opened PointsBuilder on dark-1 while
   * every other tool showed the real choice — and the write-back destroyed the
   * choice rather than merely ignoring it. Same shape as the composition bug
   * guarded in app-theme.test.mjs: the theme is a device preference, so a payload
   * value may only be a fallback for a profile that has no global value yet.
   */
  const source = await read('../src/modules/pointsbuilder/editor/main.ts');
  const at = source.indexOf('if (payload.theme)');
  assert.notEqual(at, -1, 'the payload theme branch should still exist');
  const branch = source.slice(at, at + 1200);

  assert.match(branch, /getItem\(THEME_KEY\)/, 'it must consult the global key first');
  assert.match(branch, /if \(!storedTheme\)/, 'it may only act when there is no global value');

  // The write-back must sit inside that guard, not before it.
  const guardAt = branch.indexOf('if (!storedTheme)');
  const writeAt = branch.indexOf('localStorage.setItem(THEME_KEY');
  assert.ok(writeAt > guardAt, 'the write-back must be guarded, or it clobbers the global theme');
});

test('theme rules leave the native select fallback caret intact', async () => {
  const bare = stripComments(await readGlassCss());
  for (const [, directlyThemed] of bare.matchAll(/[^{}]*\sselect\s*(?::focus|:hover)?\s*\{([^}]*)\}/g)) {
    assert.doesNotMatch(directlyThemed, /(^|[;\s])background\s*:/);
  }
  assert.match(bare, /textarea,\s*\.cp-select-trigger\)\s*\{[^}]*background:\s*var\(--input-bg\)/);
});

test('the custom dropdown keeps the native select contract', async () => {
  /*
   * The native popup is drawn by the OS and cannot be themed — an <optgroup>'s
   * transparent background is painted white, which is why the theme picker showed
   * bright bands. The replacement is a progressive enhancement: every tool still
   * drives the theme through `themeSelect.value` plus a 'change' listener, so the
   * original <select> has to stay in the DOM and keep emitting change.
   */
  const source = await read('../src/modules/controls/custom-select.ts');

  // A programmatic .value assignment does not fire change; it must be dispatched.
  assert.match(source, /dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/);
  // The tools also assign .value themselves, so the label has to mirror that back.
  assert.match(source, /select\.addEventListener\('change'/);
  assert.ok(!/select\.remove\(\)|removeChild\(select\)/.test(source), 'the native select must not be removed');

  /*
   * Scroll must REPOSITION, not close. Clicking the trigger focuses it, the
   * browser scrolls the enclosing modal to reveal the focused control, and that
   * scroll lands one frame after the panel opens — closing on scroll made the
   * dropdown open and vanish before it could be seen.
   */
  const scrollHandler = source.slice(source.indexOf("addEventListener('scroll'"));
  assert.match(scrollHandler.slice(0, 400), /openInstance\.place\(\)/, 'scroll must reposition the panel');

  // Fixed positioning is what escapes the panels' `overflow: hidden`.
  const css = await read('../public/editors/assets/shared/css/custom-select.css');
  assert.match(css, /\.cp-select-panel\s*\{[^}]*position:\s*fixed/);
  // The modal itself is transformed, so a fixed descendant would use the modal
  // as its containing block. Portal the panel to <body> and keep clicks on the
  // portaled panel from being treated as outside clicks.
  assert.match(source, /document\.body\.appendChild\(panel\)/);
  assert.match(source, /openInstance\.root\.contains\(event\.target\)\s*\|\|\s*openInstance\.panel\.contains\(event\.target\)/);

  // Every page that offers a theme must load the stylesheet.
  for (const page of LEGACY_PAGES) {
    const html = documentShell(page);
    assert.match(html, /custom-select\.css/, `${page} does not load custom-select.css`);
  }
});
