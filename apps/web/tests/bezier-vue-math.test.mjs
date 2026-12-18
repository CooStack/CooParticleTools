import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyClamp, bezierDerivative, bezierPoint, displayYToSlope, dragHandle, exportCurve,
  formatKotlin, hitTest, sampleCount, screenDeltaToWorld, slope, slopeToDisplayY,
  speedHandles, speedRange, toScreen, viewRange,
} from '../src/modules/bezier/math.ts';

const initial = () => ({
  target: { x: 1, y: 1 }, p1: { x: .33, y: 0 }, p2: { x: .66, y: 1 },
  mode: 'value', clampOn: true, showHelpers: true, count: 256,
});
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test('cubic endpoints, midpoint and analytic derivatives preserve the original polynomial', () => {
  const curve = initial();
  assert.deepEqual(bezierPoint(curve, 0), { x: 0, y: 0 });
  assert.deepEqual(bezierPoint(curve, 1), curve.target);
  close(bezierPoint(curve, .5).x, .49625);
  close(bezierPoint(curve, .5).y, .5);
  assert.deepEqual(bezierDerivative(curve, 0), { x: .99, y: 0 });
  close(bezierDerivative(curve, 1).x, 1.02);
  for (let i = 1; i < 10; i++) {
    const t = i / 10, h = 1e-5;
    const a = bezierPoint(curve, t - h), b = bezierPoint(curve, t + h);
    const d = bezierDerivative(curve, t);
    assert.ok(Math.abs((b.y - a.y) / (2 * h) - d.y) < 1e-8);
  }
});

test('clamping follows signed targets and speed mode clamps only x', () => {
  const curve = initial();
  curve.target = { x: -2, y: -3 };
  curve.p1 = { x: -8, y: 5 };
  curve.p2 = { x: 2, y: -8 };
  applyClamp(curve);
  assert.deepEqual(curve.p1, { x: -2, y: 0 });
  assert.deepEqual(curve.p2, { x: 0, y: -3 });
  curve.mode = 'speed';
  curve.p1.y = 12;
  applyClamp(curve);
  assert.equal(curve.p1.y, 12);
  curve.clampOn = false;
  curve.p1.x = 100;
  applyClamp(curve);
  assert.equal(curve.p1.x, 100);
});

test('speed range retains singular slope, constant range and zero-target conventions', () => {
  assert.equal(slope({ x: 1e-10, y: 20 }), 0);
  const curve = initial();
  curve.p1 = { x: .3, y: .3 };
  curve.p2 = { x: .7, y: .7 };
  assert.deepEqual(speedRange(curve, 64), { min: -1, max: 1 });
  assert.equal(displayYToSlope(100, { min: -3, max: 5 }, 0), 1);
  assert.equal(slopeToDisplayY(9, { min: 1, max: 1 }, 6), 3);
  for (const y of [-3, 0, .7, 5]) {
    close(slopeToDisplayY(displayYToSlope(y, { min: -4, max: 7 }, -2), { min: -4, max: 7 }, -2), y);
  }
});

test('speed drag inversion uses pre-move normalization and preserves the endpoint singularity', () => {
  for (const handle of ['s1', 's2']) {
    const curve = initial();
    curve.mode = 'speed';
    curve.count = 2;
    const range = speedRange(curve, 64);
    const current = speedHandles(curve, range)[handle === 's1' ? 0 : 1];
    const delta = { x: .04, y: .2 };
    const expectedSlope = displayYToSlope(current.y + delta.y, range, curve.target.y);
    dragHandle(curve, handle, delta);
    if (handle === 's1') close(curve.p1.y, expectedSlope * (.33 + .04));
    else close(curve.p2.y, 1 - expectedSlope * (1 - .66 - .04));
  }
  const curve = initial();
  curve.mode = 'speed';
  curve.p2.y = .8;
  dragHandle(curve, 's2', { x: 10, y: .2 });
  assert.deepEqual(curve.p2, { x: 1, y: .8 });
  dragHandle(curve, 's1', { x: -10, y: .2 });
  assert.deepEqual(curve.p1, { x: 0, y: 0 });
});

test('view normalization, count bounds and pointer transforms match original rules', () => {
  assert.deepEqual(viewRange(4, -2), { min: -2, max: 4 });
  assert.deepEqual(viewRange(2, 2), { min: 2, max: 3 });
  assert.deepEqual(viewRange('bad', 'bad'), { min: -.5, max: 1.5 });
  assert.equal(sampleCount('bad'), 256);
  assert.equal(sampleCount(''), 2);
  assert.equal(sampleCount(9000), 4096);
  assert.equal(sampleCount(9.8), 9);
  const curve = initial(), range = viewRange(-.5, 1.5);
  const point = toScreen(curve.p1, range, 708, 720);
  assert.equal(hitTest(curve, range, 708, 720, point), 'p1');
  curve.showHelpers = false;
  assert.equal(hitTest(curve, range, 708, 720, point), 'p1', 'hidden helpers remain draggable');
  assert.equal(hitTest(curve, range, 708, 720, { x: -100, y: -100 }), null);
  const delta = screenDeltaToWorld({ x: 302, y: -308 }, range, 708, 720);
  assert.deepEqual(delta, { x: 1, y: 1 });
  dragHandle(curve, 'p1', delta);
  assert.deepEqual(curve.p1, { x: 1, y: 1 });
});

test('all six Kotlin formats retain relative end handles and exact formatting', () => {
  const curve = initial();
  const args = 'RelativeLocation(1.0,1.0,0.0),RelativeLocation(0.33,0.0,0.0),RelativeLocation(-0.34,0.0,0.0),256';
  assert.equal(exportCurve(curve, 256, 'simple'), `Math3DUtil.generateBezierCurve(${args})`);
  assert.equal(exportCurve(curve, 256, 'pointsBuilder'), `PointsBuilder().addBezierCurve(${args})`);
  assert.equal(exportCurve(curve, 256, 'pointsBuilderChain'), `.addBezierCurve(${args})`);
  for (const [format, name] of [['styleScale', 'Style'], ['groupScale', 'Group'], ['compositionScale', 'Composition']]) {
    assert.equal(exportCurve(curve, 256, format), `HelperUtil.bezierValueScale${name}(256,0.01,1.0,RelativeLocation(0.33,0.0,0.0),RelativeLocation(-0.34,0.0,0.0))`);
  }
  assert.equal(formatKotlin(1 / 3), '0.333333');
  assert.equal(formatKotlin(-.00000001), '-0.0');
});
