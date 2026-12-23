import { Euler, Group, Matrix4, Object3D, Plane, Quaternion, Raycaster, Vector2, Vector3, MathUtils } from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { createThreePointsPreview } from '../preview/three-points-preview.js';
import { createDisplayLayer } from './layer';
import { snapTranslation, transformSnap, type TransformMode } from './transform-snap';
import type { EvaluatedNode, Vec3 } from './scene';

interface Handlers {
  error(message: string): void;
  select(id: string, append: boolean): void;
  transform(property: TransformMode, delta: Vec3): void;
  drag(active: boolean): void;
  cancel(): void;
  camera(position: Vec3): void;
}
const vector = (v: Vector3) => ({ x: v.x, y: v.y, z: v.z });

export function mountViewport(canvas: HTMLCanvasElement, root: string, handlers: Handlers) {
  const host = canvas.parentElement!;
  const view = createThreePointsPreview({ canvas, host });
  const { scene, camera, controls, gridBlend } = view.getInteractionContext();
  const layer = createDisplayLayer(root, scene, handlers.error, gridBlend);
  const origin = new Group();
  const target = new Object3D();
  origin.matrixAutoUpdate = false;
  origin.add(target);
  const gizmo = new TransformControls(camera, canvas);
  gizmo.setSize(0.78);
  scene.add(origin, gizmo.getHelper());
  const resize = new ResizeObserver(() => view.resize());
  resize.observe(host);
  let mode: TransformMode = 'position';
  let active: EvaluatedNode | undefined;
  let down: Vector2 | undefined;
  let dragging = false;
  let changed = false;
  let moved = false;
  let snap: ReturnType<typeof transformSnap> = null;
  const initial = new Vector3();
  const axis = new Quaternion();
  const cameraChanged = () => handlers.camera(vector(camera.position));
  controls.addEventListener('change', cameraChanged);
  cameraChanged();
  function modifiers(event: KeyboardEvent | PointerEvent) {
    const next = transformSnap(event);
    if (snap === next) return;
    snap = next;
    gizmo.setRotationSnap(snap && MathUtils.degToRad(snap.degrees));
    gizmo.setScaleSnap(snap && snap.step);
  }
  function keyChange(event: KeyboardEvent) {
    if (!dragging || event.repeat || (event.key !== 'Control' && event.key !== 'Shift')) return;
    modifiers(event);
    // 复用手柄的最后一条射线，从原始拖动量重算；松键不必再挪鼠标。
    if (moved) gizmo.pointerMove(null);
  }
  function pointerMove(event: PointerEvent) {
    if (dragging) modifiers(event);
  }
  gizmo.addEventListener('mouseDown', () => {
    down = undefined;
    controls.enabled = false;
    initial.copy(target.position);
    axis.copy(target.quaternion);
    dragging = true;
    moved = changed = false;
    handlers.drag(true);
  });
  gizmo.addEventListener('objectChange', () => {
    if (!active || !dragging) return;
    moved = true;
    const delta = new Vector3();
    if (mode === 'scale') delta.copy(target.scale);
    else if (mode === 'rotation') {
      const base = active.rotation;
      const start = new Euler(base.x * MathUtils.DEG2RAD, base.y * MathUtils.DEG2RAD, base.z * MathUtils.DEG2RAD);
      const relative = axis.clone().invert().multiply(target.quaternion);
      const euler = new Euler().setFromQuaternion(new Quaternion().setFromEuler(start).multiply(relative));
      for (const key of ['x', 'y', 'z'] as const) {
        const angle = MathUtils.radToDeg(euler[key]) - base[key];
        delta[key] = angle - 360 * Math.round(angle / 360);
      }
    } else {
      delta.subVectors(target.position, initial);
      if (snap && gizmo.axis) {
        const value = new Vector3().addVectors(active[mode], delta);
        snapTranslation(value, gizmo.axis, snap.step, gizmo.space === 'local' ? axis : null, origin.matrix, mode === 'pivot');
        delta.subVectors(value, active[mode]);
        target.position.copy(initial).add(delta);
      }
    }
    const neutral = mode === 'scale' ? 1 : 0;
    for (const key of ['x', 'y', 'z'] as const) {
      if (Math.abs(delta[key] - neutral) < 1e-12) delta[key] = neutral;
    }
    const wasChanged = changed;
    changed = delta.x !== neutral || delta.y !== neutral || delta.z !== neutral;
    if (wasChanged || changed) handlers.transform(mode, vector(delta));
  });
  gizmo.addEventListener('mouseUp', () => {
    controls.enabled = true;
    dragging = false;
    if (changed) handlers.drag(false);
    else handlers.cancel();
  });
  function cancel() {
    down = undefined;
    if (!dragging) return;
    dragging = changed = false;
    gizmo.reset();
    gizmo.pointerUp(null);
  }
  function rayAt(event: MouseEvent) {
    const rect = canvas.getBoundingClientRect();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2), camera);
    return ray;
  }
  function pointerDown(e: PointerEvent) {
    canvas.focus();
    if (e.button === 0 && !dragging) down = new Vector2(e.clientX, e.clientY);
  }
  function pointerUp(e: PointerEvent) {
    const start = down;
    down = undefined;
    if (!start || start.distanceTo(new Vector2(e.clientX, e.clientY)) > 4) return;
    for (const hit of rayAt(e).intersectObject(layer.group)) {
      let object: Object3D | null = hit.object;
      while (object && !object.userData.displayId) object = object.parent;
      if (object?.visible) {
        handlers.select(object.userData.displayId, e.shiftKey);
        return;
      }
    }
    if (!e.shiftKey) handlers.select('', false);
  }
  canvas.addEventListener('pointerdown', modifiers, true);
  canvas.addEventListener('pointermove', pointerMove, true);
  canvas.addEventListener('pointercancel', cancel);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', keyChange, true);
  window.addEventListener('keyup', keyChange, true);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointerup', pointerUp);
  return {
    sync(nodes: EvaluatedNode[], tick: number, selection: EvaluatedNode | undefined, tool: TransformMode, local: boolean, enabled: boolean) {
      layer.sync(nodes, tick);
      if (dragging) return;
      active = selection;
      if (!selection || !enabled) {
        gizmo.detach();
        return;
      }
      mode = tool;
      const parent = nodes.find(n => n.id === selection.parentId);
      if (parent) origin.matrix.fromArray(parent.worldMatrix);
      else origin.matrix.identity();
      origin.matrixWorldNeedsUpdate = true;
      target.position.copy(selection.position).add(selection.pivot);
      const worldRotation = new Quaternion();
      new Matrix4().fromArray(selection.worldMatrix).decompose(new Vector3(), worldRotation, new Vector3());
      target.quaternion.copy(origin.getWorldQuaternion(new Quaternion()).invert().multiply(worldRotation));
      target.scale.setScalar(1);
      gizmo.setMode(tool === 'rotation' ? 'rotate' : tool === 'scale' ? 'scale' : 'translate');
      gizmo.setSpace(local ? 'local' : 'world');
      gizmo.attach(target);
    },
    ground(e: DragEvent) {
      const hit = rayAt(e).ray.intersectPlane(new Plane(new Vector3(0, 1, 0)), new Vector3());
      return hit ? vector(hit) : undefined;
    },
    focus(nodes: EvaluatedNode[]) {
      if (!nodes.length) return view.resetCamera();
      const center = new Vector3();
      for (const node of nodes) center.add(node.worldPosition);
      center.divideScalar(nodes.length);
      let radius = 1;
      for (const node of nodes) radius = Math.max(radius, center.distanceTo(node.worldPosition) + 0.7);
      const angle = Math.atan(Math.tan(MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
      camera.position.sub(controls.target).setLength(radius / Math.sin(angle)).add(center);
      controls.target.copy(center);
      controls.update();
    },
    cancel,
    dispose() {
      resize.disconnect();
      canvas.removeEventListener('pointerdown', modifiers, true);
      canvas.removeEventListener('pointermove', pointerMove, true);
      canvas.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', keyChange, true);
      window.removeEventListener('keyup', keyChange, true);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointerup', pointerUp);
      controls.removeEventListener('change', cameraChanged);
      gizmo.detach();
      gizmo.dispose();
      layer.dispose();
      view.dispose();
    }
  };
}
