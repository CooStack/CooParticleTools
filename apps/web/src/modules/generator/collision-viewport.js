import { Euler, MathUtils, Object3D, Raycaster, Vector2, Vector3 } from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { COLLISION_SNAP_DEFAULTS } from './preview-collision.js';

const modes = { KeyV: 'translate', KeyR: 'rotate', KeyS: 'scale' };
const axes = ['x', 'y', 'z'];
const corners = [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z => new Vector3(x, y, z))));
const plain = (vector) => Object.fromEntries(axes.map(axis => [axis, Number(vector[axis].toFixed(8))]));

export function createCollisionViewport({ scene, camera, controls, canvas, collisionBlocks, selectCollisionBlocks }, commit) {
  const pivot = new Object3D();
  pivot.name = 'collision-selection-pivot';
  scene.add(pivot);
  const transform = new TransformControls(camera);
  transform.setSize(0.7);
  const helper = transform.getHelper();
  helper.name = 'collision-selection-transform';
  scene.add(helper);
  transform.detach();

  const host = canvas.parentElement;
  const marquee = document.createElement('div');
  marquee.className = 'collision-selection-box';
  marquee.hidden = true;
  host.append(marquee);
  const previousTabIndex = canvas.getAttribute('tabindex');
  canvas.tabIndex = 0;
  const ray = new Raycaster();
  const point = new Vector3();
  let selected = new Set();
  let mode = null;
  let gesture = null;
  let active = false;
  let blocks;
  let snap = COLLISION_SNAP_DEFAULTS;
  const selectedMeshes = () => collisionBlocks.children.filter(mesh => selected.has(mesh.userData.collisionBlockId));

  function syncSelection() {
    selectCollisionBlocks(selected);
    const meshes = selectedMeshes();
    if (!active || !mode || !meshes.length) {
      transform.detach();
      return;
    }
    pivot.position.set(0, 0, 0);
    for (const mesh of meshes) pivot.position.add(mesh.position);
    pivot.position.divideScalar(meshes.length);
    pivot.quaternion.identity();
    if (mode === 'scale' && meshes.length === 1) pivot.quaternion.copy(meshes[0].quaternion);
    pivot.scale.set(1, 1, 1);
    transform.setMode(mode);
    transform.setSpace(mode === 'scale' ? 'local' : 'world');
    transform.attach(pivot);
    helper.updateMatrixWorld(true);
  }

  function pointer(event, rect, button) {
    return { x: (event.clientX - rect.left) / rect.width * 2 - 1, y: 1 - (event.clientY - rect.top) / rect.height * 2, button };
  }

  function down(event) {
    if (!active || !collisionBlocks.children.length || !event.isPrimary || event.button !== 0 || gesture) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    const rect = canvas.getBoundingClientRect();
    const pos = pointer(event, rect, 0);
    scene.updateMatrixWorld(true);
    transform.pointerHover(pos);
    helper.updateMatrixWorld(true);
    transform.pointerDown(pos);
    gesture = {
      id: event.pointerId, rect, pos, x: event.clientX, y: event.clientY, controlsEnabled: controls.enabled,
      additive: event.ctrlKey || event.metaKey || event.shiftKey,
      transform: transform.dragging ? selectedMeshes().map(mesh => ({
        mesh, center: mesh.position.clone(), size: mesh.scale.clone(), rotation: mesh.quaternion.clone()
      })) : null,
      center: pivot.position.clone()
    };
    controls.enabled = false;
  }

  function updateTransform(pos, shift) {
    transform.setRotationSnap(shift ? MathUtils.degToRad(snap.angle) : null);
    transform.pointerMove(pos);
    // Snap offsets from the start of the drag, including non-grid pivots and custom scale steps.
    if (shift && transform.axis && mode !== 'rotate') {
      const translating = mode === 'translate';
      const value = translating ? pivot.position : pivot.scale;
      const step = translating ? snap.move : snap.scale;
      for (const axis of axes) {
        if (!transform.axis.includes(axis.toUpperCase())) continue;
        const start = translating ? gesture.center[axis] : 1;
        value[axis] = start + Math.round((value[axis] - start) / step) * step;
      }
    }
    const factor = mode === 'scale' ? point.copy(pivot.scale).clampScalar(0, Infinity) : null;
    for (const { mesh, center, size, rotation } of gesture.transform) {
      if (mode === 'translate') mesh.position.copy(center).sub(gesture.center).add(pivot.position);
      if (mode === 'rotate') {
        mesh.position.copy(center).sub(gesture.center).applyQuaternion(pivot.quaternion).add(gesture.center);
        mesh.quaternion.copy(rotation).premultiply(pivot.quaternion);
      }
      if (mode === 'scale') {
        mesh.position.copy(center).sub(gesture.center).multiply(factor).add(gesture.center);
        mesh.scale.copy(size).multiply(factor).clampScalar(0.01, Infinity);
      }
    }
  }

  function selectionRect(event) {
    const { rect, x, y } = gesture;
    const endX = MathUtils.clamp(event.clientX, rect.left, rect.right);
    const endY = MathUtils.clamp(event.clientY, rect.top, rect.bottom);
    return [Math.min(x, endX), Math.min(y, endY), Math.max(x, endX), Math.max(y, endY)];
  }

  function move(event) {
    if (!active) return;
    const pos = pointer(event, canvas.getBoundingClientRect(), -1);
    if (!gesture) {
      transform.pointerHover(pos);
      return;
    }
    if (gesture.id !== event.pointerId) return;
    event.stopImmediatePropagation();
    if (gesture.transform) {
      gesture.lastPointer = pos;
      updateTransform(pos, event.shiftKey);
      return;
    }
    const { rect, x, y } = gesture;
    if (!gesture.box && Math.hypot(event.clientX - x, event.clientY - y) < 4) return;
    gesture.box = selectionRect(event);
    const [left, top, right, bottom] = gesture.box;
    Object.assign(marquee.style, {
      left: `${(left - rect.left) / rect.width * 100}%`, top: `${(top - rect.top) / rect.height * 100}%`,
      width: `${(right - left) / rect.width * 100}%`, height: `${(bottom - top) / rect.height * 100}%`
    });
    marquee.hidden = false;
  }

  function boxHits([left, top, right, bottom], rect) {
    return collisionBlocks.children.filter(mesh => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const corner of corners) {
        point.copy(corner).applyMatrix4(mesh.matrixWorld).project(camera);
        if (point.z < -1 || point.z > 1) continue;
        const x = rect.left + (point.x + 1) * rect.width / 2;
        const y = rect.top + (1 - point.y) * rect.height / 2;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y);
        x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      return x1 >= left && x0 <= right && y1 >= top && y0 <= bottom;
    });
  }

  function finish(event, cancel = false) {
    if (!gesture || (event?.pointerId != null && gesture.id !== event.pointerId)) return;
    event?.stopImmediatePropagation();
    const previous = gesture;
    const updates = new Map();
    if (previous.transform) {
      transform.pointerUp(null);
      for (const { mesh, center, size, rotation } of previous.transform) {
        if (cancel) {
          mesh.position.copy(center);
          mesh.scale.copy(size);
          mesh.quaternion.copy(rotation);
          continue;
        }
        const update = {};
        if (center.distanceToSquared(mesh.position) > 1e-16) update.center = plain(mesh.position);
        if (size.distanceToSquared(mesh.scale) > 1e-16) update.size = plain(mesh.scale);
        if (1 - Math.abs(rotation.dot(mesh.quaternion)) > 1e-14) {
          const angles = new Euler().setFromQuaternion(mesh.quaternion);
          update.rotation = plain({ x: MathUtils.radToDeg(angles.x), y: MathUtils.radToDeg(angles.y), z: MathUtils.radToDeg(angles.z) });
        }
        if (Object.keys(update).length) updates.set(mesh.userData.collisionBlockId, update);
      }
    } else if (!cancel) {
      scene.updateMatrixWorld(true);
      ray.setFromCamera(new Vector2(previous.pos.x, previous.pos.y), camera);
      const hits = previous.box ? boxHits(selectionRect(event), previous.rect)
        : ray.intersectObjects(collisionBlocks.children, false).slice(0, 1).map(hit => hit.object);
      if (!previous.additive) selected.clear();
      for (const mesh of hits) {
        const id = mesh.userData.collisionBlockId;
        if (previous.additive && !previous.box && selected.has(id)) selected.delete(id);
        else selected.add(id);
      }
    }
    gesture = null;
    controls.enabled = previous.controlsEnabled;
    marquee.hidden = true;
    if (canvas.hasPointerCapture(previous.id)) canvas.releasePointerCapture(previous.id);
    syncSelection();
    if (updates.size) commit(updates);
  }

  const up = (event) => finish(event);
  const cancel = (event) => finish(event, true);
  const events = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel, lostpointercapture: cancel };
  const shiftReleased = (event) => {
    if (event.key === 'Shift' && gesture?.lastPointer) updateTransform(gesture.lastPointer, event.shiftKey);
  };
  for (const [event, listener] of Object.entries(events)) canvas.addEventListener(event, listener, true);
  window.addEventListener('blur', cancel);
  window.addEventListener('keyup', shiftReleased);
  return {
    setState(next) {
      if (!next.active || blocks !== next.blocks) finish(null, true);
      active = next.active;
      blocks = next.blocks;
      snap = next.snap;
      if (!active) selected.clear();
      else selected = new Set([...selected].filter(id => blocks.some(block => block.id === id)));
      if (!gesture) syncSelection();
    },
    handleKey(event) {
      if (!active || event.target !== canvas) return false;
      if (event.key === 'Shift' && gesture?.lastPointer) {
        updateTransform(gesture.lastPointer, event.type === 'keydown');
        return false;
      }
      if (event.type !== 'keydown') return false;
      if (event.code === 'Escape' && (gesture || selected.size)) {
        if (gesture) finish(null, true);
        else { selected.clear(); mode = null; syncSelection(); }
      } else if (selected.size && !gesture && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && modes[event.code]) {
        mode = modes[event.code];
        syncSelection();
      } else return false;
      event.preventDefault();
      return true;
    },
    dispose() {
      finish(null, true);
      selectCollisionBlocks([]);
      for (const [event, listener] of Object.entries(events)) canvas.removeEventListener(event, listener, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keyup', shiftReleased);
      if (previousTabIndex === null) canvas.removeAttribute('tabindex');
      else canvas.setAttribute('tabindex', previousTabIndex);
      helper.dispose();
      scene.remove(helper, pivot);
    }
  };
}
