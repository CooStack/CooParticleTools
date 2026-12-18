import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  parseQuery, applyConfig, exportConfig, handlePoint, handleModel,
  resetLinear, evaluateAtTick, autoYRange, normalizeYRange
} from '../src/modules/composition/bezier/math.ts';

test('query coercion preserves missing, empty, invalid, tick and mode semantics', () => {
  assert.deepEqual(parseQuery('').state, {
    min: 0, max: 0, tick: 1, c1x: 0, c1y: 0, c1z: 0, c2x: 0, c2y: 0, c2z: 0, snapSEY: false
  });
  const { state, mode, theme } = parseQuery('?min=oops&max=oops&tick=oops&c1x=oops&c2x=oops&snapSEY=1&theme=light-1');
  assert.equal(mode, 'scale');
  assert.equal(theme, 'glass-light');
  assert.equal(state.min, 0.01);
  assert.equal(state.max, 4);
  assert.equal(state.tick, 18);
  assert.equal(state.c1x, 0.17106);
  assert.equal(state.c2x, 0);
  assert.equal(state.snapSEY, true);
  assert.equal(parseQuery('?mode=angle_ease&tick=32').state.tick, 1);
});

for (const mode of ['scale', 'angle_ease']) {
  test(`${mode}: coordinates round trip, linear reset, Z preservation and curve endpoints`, () => {
    const { state } = parseQuery(`?mode=${mode}&min=2&max=8&tick=18&c1z=3&c2z=7`);
    resetLinear(state, mode);
    for (const target of ['c1', 'c2']) {
      const point = handlePoint(target, state, mode);
      const model = handleModel(target, point, state, mode);
      assert.ok(Math.abs(model.x - state[`${target}x`]) < 1e-12);
      assert.ok(Math.abs(model.y - state[`${target}y`]) < 1e-12);
    }
    assert.equal(evaluateAtTick(0, state, mode), 2);
    assert.equal(evaluateAtTick(state.tick, state, mode), 8);
    for (let i = 1; i < 10; i++) assert.ok(Math.abs(evaluateAtTick(i / 10 * state.tick, state, mode) - (2 + i / 10 * 6)) < 1e-6);
    assert.equal(state.c1z, 3);
    assert.equal(state.c2z, 7);
    const output = exportConfig(state, mode);
    assert.equal('snapSEY' in output, false);
    output.min = 100;
    assert.equal(state.min, 2);
  });
}

test('config updates normalize synchronously, merge partial fields and reject non-objects', () => {
  const { state } = parseQuery('?min=2&max=8&tick=18');
  applyConfig(state, 'scale', { tick: 3.9, c1x: 8, c2x: -5, min: 'bad', c1z: '4', max: null });
  assert.equal(state.tick, 3);
  assert.equal(state.c1x, 3);
  assert.equal(state.c2x, 0);
  assert.equal(state.min, 2);
  assert.equal(state.max, 0);
  assert.equal(state.c1z, 4);
  const old = { ...state };
  applyConfig(state, 'scale', null);
  assert.deepEqual(state, old);
  applyConfig(state, 'angle_ease', { tick: 90, c1x: -1, c2x: -80 });
  assert.equal(state.tick, 1);
  assert.equal(state.c1x, 0);
  assert.equal(state.c2x, -1);
});

test('Y ranges preserve flat-curve padding and reversed/equal bounds', () => {
  const range = autoYRange(parseQuery('').state, 'scale');
  assert.equal(range.lo, -0.14);
  assert.ok(Math.abs(range.hi - 1.14) < 1e-12);
  assert.deepEqual(normalizeYRange(3, -2), { lo: -2, hi: 3 });
  assert.deepEqual(normalizeYRange(2, 2), { lo: 2, hi: 2.000001 });
});

test('Vue owns template, controls, pointer events and explicit exposed contract', async () => {
  const component = await readFile(new URL('../src/pages/composition/CompositionBezierEditor.vue', import.meta.url), 'utf8');
  const composable = await readFile(new URL('../src/modules/composition/bezier/useCompositionBezier.ts', import.meta.url), 'utf8');
  assert.match(component, /<script setup lang="ts">/);
  assert.match(component, /defineExpose\(api\)/);
  assert.match(component, /<VectorInput/);
  assert.match(component, /<NumericInput/);
  assert.match(component, /@lostpointercapture="pointerEnd"/);
  assert.doesNotMatch(component, /<input[^>]+type="number"|<select|v-html|innerHTML/);
  assert.doesNotMatch(composable, /querySelector|getElementById|innerHTML|@ts-nocheck|\bany\b/);
  assert.match(composable, /onBeforeUnmount/);
  assert.match(composable, /resizeObserver\?\.disconnect/);
  assert.match(composable, /cancelAnimationFrame\(raf\)/);
});
