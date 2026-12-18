import { Euler, Group, Matrix4, Object3D, Plane, Quaternion, Raycaster, Vector2, Vector3, MathUtils } from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { createThreePointsPreview } from '../preview/three-points-preview.js';
import { createDisplayLayer } from './layer';
import type { EvaluatedNode, Vec3 } from './scene';

export type TransformMode = 'position' | 'rotation' | 'scale' | 'pivot';
interface Handlers {
  error(message: string): void;
  select(id: string, append: boolean): void;
  edit(property: TransformMode, value: Vec3): void;
  drag(active: boolean): void;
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
  const initial = new Vector3();
  const axis = new Quaternion();
  const cameraChanged = () => handlers.camera(vector(camera.position));
  controls.addEventListener('change', cameraChanged);
  cameraChanged();
  gizmo.addEventListener('mouseDown', () => {
    down = undefined;
    controls.enabled = false;
    initial.copy(target.position);
    axis.copy(target.quaternion);
    dragging = true;
    handlers.drag(true);
  });
  gizmo.addEventListener('objectChange', () => {
    if (!active || !dragging) return;
    const result = new Vector3().copy(active[mode]);
    if (mode === 'scale') result.multiply(target.scale);
    else if (mode === 'rotation') {
      const start = new Euler(result.x * MathUtils.DEG2RAD, result.y * MathUtils.DEG2RAD, result.z * MathUtils.DEG2RAD);
      const relative = axis.clone().invert().multiply(target.quaternion);
      const euler = new Euler().setFromQuaternion(new Quaternion().setFromEuler(start).multiply(relative));
      for (const key of ['x', 'y', 'z'] as const) {
        const angle = MathUtils.radToDeg(euler[key]);
        result[key] = angle + 360 * Math.round((result[key] - angle) / 360);
      }
    } else result.add(target.position.clone().sub(initial));
    handlers.edit(mode, vector(result));
  });
  gizmo.addEventListener('mouseUp', () => {
    controls.enabled = true;
    dragging = false;
    handlers.drag(false);
  });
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
    cancel() {
      if (!dragging) return;
      dragging = false;
      gizmo.reset();
      gizmo.pointerUp(null);
    },
    dispose() {
      resize.disconnect();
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
