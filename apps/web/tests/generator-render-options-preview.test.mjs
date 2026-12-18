import assert from 'node:assert/strict';
import test from 'node:test';
import { Euler, Quaternion, Vector3 } from 'three';
import { createEmitterCard, createGeneratorProject } from '../src/modules/generator/defaults.js';
import { createGeneratorPreviewRuntime } from '../src/modules/generator/preview-simulation.js';
import { normalizeParticlePath } from '../src/modules/generator/path.js';
import { createParticleQuadTransform, particleScalePivotOffset } from '../src/modules/preview/particle-quad-transform.js';
import { PARTICLE_SCALE_PIVOTS } from '../src/modules/generator/render-options.js';

const basis = createParticleQuadTransform();
const axis = (x, y, z) => new Vector3(x, y, z);
const cameraPosition = axis(0, 0, 10);
const cameraRotation = new Quaternion();
const origin = axis(0, 0, 0);
const orientation = (point, alpha) => basis.orientation(new Quaternion(), point, origin, cameraPosition, cameraRotation, alpha);
const point = (options = {}) => ({ x: 5, y: 0, z: 0, prevX: 4, pitch: 0, yaw: 0, roll: 0, ...options });
const almost = (actual, expected) => assert.ok(actual.distanceTo(expected) < 1e-9, `${actual.toArray()} != ${expected.toArray()}`);

test('all nine particle anchors stay fixed under independent scaling and rotation', () => {
  assert.equal(PARTICLE_SCALE_PIVOTS.length, 9);
  assert.equal(new Set(PARTICLE_SCALE_PIVOTS.map(({ id }) => particleScalePivotOffset(id).join(','))).size, 9);
  for (const { id } of PARTICLE_SCALE_PIVOTS) {
    const [x, y] = particleScalePivotOffset(id);
    const scale = axis(2, 7, 1);
    const q = new Quaternion().setFromEuler(new Euler(0.2, 0.3, 1.2));
    const anchor = axis(2, 1, 5);
    const center = basis.center(anchor.clone(), scale, q, id);
    almost(center.add(axis(x * scale.x / 2, y * scale.y / 2, 0).applyQuaternion(q)), anchor);
  }
});

test('motion overrides free orientation and axis but keeps the texture up vector during roll', () => {
  for (const billboardMode of ['none', 'axis_billboard']) {
    for (const roll of [0, 90, 143]) {
      const q = orientation(point({ billboardMode, followMotion: true, roll, axis: { x: 0, y: 0, z: 1 } }));
      almost(axis(0, 1, 0).applyQuaternion(q), axis(1, 0, 0));
    }
  }
  const q = orientation(point({ billboardMode: 'none', followMotion: true, x: 4, y: -1, prevY: 0 }));
  almost(axis(0, 1, 0).applyQuaternion(q), axis(0, -1, 0));
});

test('full billboards ignore movement and stationary particles retain configured orientation', () => {
  const full = orientation(point({ billboardMode: 'face_camera', followMotion: true }));
  almost(axis(0, 1, 0).applyQuaternion(full), axis(0, 1, 0));
  const stationary = orientation(point({ billboardMode: 'none', followMotion: true, prevX: 5, roll: 90 }));
  almost(axis(0, 1, 0).applyQuaternion(stationary), axis(-1, 0, 0));
  const axial = orientation(point({ billboardMode: 'axis_billboard', followMotion: true, prevX: 5, axis: { x: 0, y: 0, z: 1 } }));
  almost(axis(0, 1, 0).applyQuaternion(axial), axis(0, 0, 1));
});

test('free rotation interprets non-commuting angles in API XYZ order', () => {
  const result = orientation(point({ billboardMode: 'none', pitch: 45, yaw: 60, roll: 23 }));
  const expected = new Quaternion().setFromEuler(new Euler(Math.PI / 4, Math.PI / 3, 23 * Math.PI / 180, 'XYZ'));
  assert.ok(result.angleTo(expected) < 1e-7);
});

test('explicit path rotation takes priority and interpolates between effective path orientations', () => {
  const q = orientation(point({
    billboardMode: 'none',
    followMotion: true,
    pathRotation: { roll: 90 },
    prevPathRotation: { roll: 0 }
  }), 0.5);
  almost(axis(0, 1, 0).applyQuaternion(q), axis(-Math.SQRT1_2, Math.SQRT1_2, 0));
});

function makeProject({ useGPU = false, render = {}, ...project } = {}) {
  return createGeneratorProject({
    emitters: [createEmitterCard({
      useGPU,
      emitter: { type: 'point' },
      emission: { mode: 'once', startTick: 0 },
      particle: { countMin: 1, countMax: 1, speedMin: 0, speedMax: 0, lifeMin: 20, lifeMax: 20 },
      render
    })],
    ...project
  });
}

test('CPU and GPU billboards keep the packed fast path with per-particle pivots', () => {
  for (const useGPU of [false, true]) {
    const project = makeProject({ useGPU, render: { billboardMode: 'face_camera', scalePivot: 'TOP_RIGHT', followMotion: true } });
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(project);
    const render = runtime.snapshotRenderData(project);
    assert.equal(render.kind, 'preview-buffers');
    assert.deepEqual(Array.from(render.scalePivots.subarray(0, 2)), [1, 1]);
    assert.equal(runtime.snapshot(project)[0].scalePivot, 'TOP_RIGHT');
  }
});

test('both backends keep followMotion when explicit path facing takes and releases precedence', () => {
  for (const useGPU of [false, true]) {
    const project = makeProject({ useGPU, render: { billboardMode: 'axis_billboard', followMotion: true } });
    const card = project.emitters[0];
    card.path = normalizeParticlePath({
      enabled: true, faceMotion: true, forwardAxis: 'MODEL_POSITIVE_X', playPeriodTicks: 4, segmentType: 'LINEAR',
      points: [{ position: { x: 0, y: 0, z: 0 } }, { position: { x: 0, y: 0, z: 4 } }]
    });
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(project);
    const [withPath] = runtime.snapshot(project);
    assert.equal(withPath.billboardMode, 'none');
    assert.equal(withPath.followMotion, true);
    assert.ok(withPath.pathRotation);
    const lastYaw = withPath.yaw;
    runtime.step(project, 5);
    const [held] = runtime.snapshot(project);
    assert.equal(held.billboardMode, 'none');
    assert.equal(held.followMotion, true);
    assert.equal(held.pathRotation, null);
    assert.equal(held.yaw, lastYaw);
    card.path.faceMotion = false;
    runtime.reset();
    runtime.step(project);
    const [withoutFacing] = runtime.snapshot(project);
    assert.equal(withoutFacing.billboardMode, 'axis_billboard');
    assert.equal(withoutFacing.followMotion, true);
    almost(axis(0, 1, 0).applyQuaternion(orientation(withoutFacing)), axis(0, 0, 1));
  }
});

test('shared GPU matrix movement contributes to actual previous-to-current displacement', () => {
  const project = makeProject({
    render: { billboardMode: 'none', followMotion: true },
    sharedGpuSpace: { enabled: true },
    doTick: { actions: [{ kind: 'translate', vector: { x: 5 }, from: 1, until: 1 }] }
  });
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project, 2);
  const [moving] = runtime.snapshotRenderData(project);
  assert.equal(moving.prevX, 0);
  assert.equal(moving.x, 5);
  almost(axis(0, 1, 0).applyQuaternion(orientation(moving)), axis(1, 0, 0));
  runtime.step(project, 1);
  const [stopped] = runtime.snapshotRenderData(project);
  assert.equal(stopped.prevX, stopped.x);
  almost(axis(0, 1, 0).applyQuaternion(orientation(stopped)), axis(0, 1, 0));
});
