import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { buildPathSampler, pathPositionAt, evaluateParticlePath, transformPathPosition, movePathPoint, movePathPoints, validateParticlePath } from './path.js';

export function createPathViewport({ scene, camera, controls, canvas }, callbacks) {
  const group = new THREE.Group();
  group.name = 'particle-path-overlay';
  scene.add(group);
  const target = new THREE.Object3D();
  target.name = 'particle-path-selection';
  scene.add(target);
  const transform = new TransformControls(camera, canvas);
  transform.setMode('translate');
  transform.setSpace('world');
  transform.setSize(0.7);
  transform.enabled = false;
  scene.add(transform.getHelper());
  transform.getHelper().name = 'particle-path-transform';
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const plane = new THREE.Plane();
  let state = {}, picking = [], sourcePicking = [], drag = null, box = null, pendingAnchor = null, updating = false, draft = null, lastPointerId;
  const marquee = document.createElement('div');
  marquee.className = 'path-selection-box';
  Object.assign(marquee.style, { display: 'none', position: 'absolute', pointerEvents: 'none', zIndex: '10', boxSizing: 'border-box',
    border: '1px solid var(--accent)', background: 'color-mix(in srgb, var(--accent) 15%, transparent)' });
  canvas.parentElement.append(marquee);
  function drawBox() {
    // Map client coordinates into the overlay's containing block, including CSS scale and borders.
    const host = marquee.offsetParent;
    const rect = host.getBoundingClientRect();
    const scaleX = rect.width / host.offsetWidth || 1, scaleY = rect.height / host.offsetHeight || 1;
    Object.assign(marquee.style, {
      left: `${(Math.min(box.x, box.endX ?? box.x) - rect.left) / scaleX - host.clientLeft + host.scrollLeft}px`,
      top: `${(Math.min(box.y, box.endY ?? box.y) - rect.top) / scaleY - host.clientTop + host.scrollTop}px`,
      width: `${Math.abs((box.endX ?? box.x) - box.x) / scaleX}px`,
      height: `${Math.abs((box.endY ?? box.y) - box.y) / scaleY}px`
    });
  }
  const vector = (p) => new THREE.Vector3(p.x, p.y, p.z);
  const plain = (v) => ({ x: v.x, y: v.y, z: v.z });
  const origin = () => drag ? drag.origin.clone() : state.origin ? vector(state.origin) : new THREE.Vector3();
  const displayed = (path, point) => vector(transformPathPosition(path, point)).add(origin());
  const indices = () => state.selection?.indices || (state.selection ? [state.selection.index] : []);
  const locked = () => indices().some(index => (state.boundFields || []).some(key =>
    key === `${index}.${state.selection.part}` || key.startsWith(`${index}.${state.selection.part}.`)));
  const absolute = (path, selection) => {
    if (selection.part === 'position' && selection.indices?.length > 1) {
      const center = new THREE.Vector3();
      for (const index of selection.indices) center.add(displayed(path, path.points[index].position));
      return center.divideScalar(selection.indices.length);
    }
    const p = path.points[selection.index];
    return displayed(path, selection.part === 'position' ? p.position : plain(vector(p.position).add(vector(p[selection.part]))));
  };
  function clear() {
    group.traverse((object) => { object.geometry?.dispose(); object.material?.dispose(); });
    group.clear();
    picking = [];
    sourcePicking = [];
  }
  function line(points, color) {
    const mesh = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, depthTest: false }));
    mesh.renderOrder = 10;
    group.add(mesh);
  }
  function marker(position, color, radius, selection) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false }));
    mesh.position.copy(position);
    mesh.renderOrder = 20;
    mesh.userData.selection = selection;
    group.add(mesh);
    if (selection) picking.push(mesh);
  }
  function render() {
    clear();
    transform.enabled = Boolean(state.editing && state.visible);
    if (state.visible) {
      for (const emitter of state.emitters || []) {
        const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshBasicMaterial({
          color: emitter.id === state.owner ? 0xffc96a : 0x98a4b0, wireframe: true, depthTest: false
        }));
        mesh.position.copy(vector(emitter.position));
        mesh.userData.emitterId = emitter.id;
        mesh.renderOrder = 15;
        group.add(mesh);
        sourcePicking.push(mesh);
      }
    }
    const path = draft || state.path;
    if (!path || validateParticlePath(path).length || !state.visible || state.showPath === false) {
      transform.detach();
      return;
    }
    const at = (p) => displayed(path, p);
    line(Array.from({ length: 161 }, (_, i) => at(pathPositionAt(path, i / 160))), 0x4dd5c2);
    const sampler = buildPathSampler(path);
    const motion = (age) => vector(evaluateParticlePath(path, age, state.lifetime || 40, sampler, state.birth).position).add(origin());
    const cycle = path.playPeriodTicks > 0 ? path.playPeriodTicks : state.lifetime || 40;
    if (path.offsetRadius > 0 || path.offsetMode !== 'NONE') {
      line(Array.from({ length: 201 }, (_, i) => motion(i / 200 * cycle)), 0xffb565);
    }
    marker(motion(state.referenceAge || 0), 0xffdf75, 0.07);
    if (state.currentPosition && !draft) marker(vector(state.currentPosition), 0xff80b0, 0.085);
    for (const u of [0.2, 0.5, 0.8]) {
      const p = at(pathPositionAt(path, u));
      const direction = at(pathPositionAt(path, u + 0.005)).sub(p).normalize();
      if (direction.lengthSq()) group.add(new THREE.ArrowHelper(direction, p, 0.22, 0x4dd5c2, 0.09, 0.055));
    }
    if (!state.editing) { transform.detach(); return; }
    path.points.forEach((p, index) => {
      const anchor = at(p.position);
      marker(anchor, indices().includes(index) ? 0xffdf75 : 0xffffff, 0.055, { index, part: 'position' });
      if (path.segmentType === 'BEZIER') {
        for (const part of ['inHandle', 'outHandle']) {
          const handle = at(plain(vector(p.position).add(vector(p[part]))));
          line([anchor, handle], part === 'inHandle' ? 0xf08fba : 0x89b9ff);
          marker(handle, part === 'inHandle' ? 0xf08fba : 0x89b9ff, 0.04, { index, part });
        }
      }
    });
    if (state.selection && indices().length && path.points[state.selection.index] && !locked()) {
      updating = true;
      target.position.copy(absolute(path, state.selection));
      transform.attach(target);
      updating = false;
    } else transform.detach();
  }
  function rayFrom(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    ray.setFromCamera(pointer, camera);
  }
  function begin(kind, event) {
    if (drag || !state.selection || !state.path) return;
    draft = JSON.parse(JSON.stringify(state.path));
    drag = { kind, before: JSON.parse(JSON.stringify(state.path)), start: absolute(state.path, state.selection), origin: origin(), pointerId: event?.pointerId ?? lastPointerId };
    controls.enabled = false;
    callbacks.begin?.();
  }
  function move(position, event = {}) {
    if (!drag) return;
    const value = position.clone();
    const axis = state.axis || (drag.kind === 'gizmo' && /^[XYZ]$/.test(transform.axis) ? transform.axis : '');
    for (const key of ['x', 'y', 'z']) if (axis && axis !== key.toUpperCase()) value[key] = drag.start[key];
    const snap = event.ctrlKey && event.shiftKey && state.combinedSnapStep ? state.combinedSnapStep
      : event.shiftKey ? Math.max(0.000001, Number(state.shiftSnapStep) || 0.01)
      : event.ctrlKey ? Math.max(0.000001, Number(state.ctrlSnapStep) || 0.1)
        : state.snap ? Math.max(0.000001, Number(state.snapStep) || 0.25) : 0;
    if (snap) for (const key of ['x', 'y', 'z']) if (!axis || axis === key.toUpperCase()) value[key] = Math.round(value[key] / snap) * snap;
    const local = vector(transformPathPosition(drag.before, plain(value.sub(drag.origin)), true));
    if (state.selection.part === 'position' && indices().length > 1) {
      const start = vector(transformPathPosition(drag.before, plain(drag.start.clone().sub(drag.origin)), true));
      draft = movePathPoints(drag.before, indices(), plain(local.sub(start)));
    } else {
      if (state.selection.part !== 'position') local.sub(vector(drag.before.points[state.selection.index].position));
      draft = movePathPoint(drag.before, state.selection.index, state.selection.part, plain(local));
    }
    callbacks.draft?.(draft);
    render();
  }
  function finish(cancel = false) {
    if (!drag) return;
    const result = cancel ? drag.before : draft;
    const id = drag.pointerId;
    drag = null;
    draft = null;
    controls.enabled = true;
    if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    if (transform.dragging) transform.pointerUp({ button: 0 });
    transform.disconnect();
    transform.connect(canvas);
    if (cancel) callbacks.cancel?.();
    else callbacks.commit?.(result);
    render();
  }
  function down(event) {
    lastPointerId = event.pointerId;
    if (event.button !== 0 || !state.visible) return;
    rayFrom(event);
    if (!state.editing) {
      const source = ray.intersectObjects(sourcePicking)[0];
      if (source) { event.stopImmediatePropagation(); callbacks.emitter?.(source.object.userData.emitterId); }
      return;
    }
    if (transform.axis) return;
    const hit = ray.intersectObjects(picking)[0];
    event.stopImmediatePropagation();
    if (!hit) {
      box = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, before: state.selection,
        previousControls: controls.enabled, additive: event.shiftKey || event.ctrlKey || event.metaKey };
      controls.enabled = false;
      canvas.setPointerCapture(event.pointerId);
      marquee.style.display = 'block';
      drawBox();
      return;
    }
    const selection = hit.object.userData.selection;
    const selected = indices();
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const nextIndices = selection.part !== 'position' ? [selection.index]
      : additive ? selected.includes(selection.index) ? selected.filter(i => i !== selection.index) : [...selected, selection.index]
        : selected.includes(selection.index) ? selected : [selection.index];
    if (additive) {
      pendingAnchor = {
        event: { clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId },
        clickSelection: { ...selection, indices: nextIndices },
        dragSelection: { ...selection, indices: selection.part === 'position' && selected.includes(selection.index) ? selected : [selection.index] },
        previousControls: controls.enabled
      };
      controls.enabled = false;
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    state.selection = { ...selection, indices: nextIndices };
    callbacks.select?.(state.selection);
    if (locked()) { render(); return; }
    begin('plane', event);
    camera.getWorldDirection(plane.normal);
    plane.setFromNormalAndCoplanarPoint(plane.normal, drag.start);
    drag.hit = ray.ray.intersectPlane(plane, new THREE.Vector3())?.clone() || drag.start.clone();
    canvas.setPointerCapture(event.pointerId);
    render();
  }
  function pointerMove(event) {
    if (pendingAnchor) {
      event.stopImmediatePropagation();
      const pending = pendingAnchor;
      if (Math.hypot(event.clientX - pending.event.clientX, event.clientY - pending.event.clientY) < 4) return;
      state.selection = pending.dragSelection;
      callbacks.select?.(state.selection);
      if (locked()) { finishAnchorClick(true); render(); return; }
      pendingAnchor = null;
      begin('plane', pending.event);
      camera.getWorldDirection(plane.normal);
      plane.setFromNormalAndCoplanarPoint(plane.normal, drag.start);
      rayFrom(pending.event);
      drag.hit = ray.ray.intersectPlane(plane, new THREE.Vector3())?.clone() || drag.start.clone();
    }
    if (box) {
      event.stopImmediatePropagation();
      box.endX = event.clientX; box.endY = event.clientY;
      drawBox();
      return;
    }
    if (!drag || drag.kind !== 'plane') return;
    event.stopImmediatePropagation();
    rayFrom(event);
    const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (hit) move(drag.start.clone().add(hit.sub(drag.hit)), event);
  }
  function up(event) {
    if (pendingAnchor) { event.stopImmediatePropagation(); finishAnchorClick(false); return; }
    if (box) { event.stopImmediatePropagation(); finishBox(false); return; }
    if (drag) { event.stopImmediatePropagation(); finish(); }
  }
  function key(event) {
    if (pendingAnchor && event.code === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finishAnchorClick(true); return; }
    if (box && event.code === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finishBox(true); return; }
    if (!drag || /INPUT|TEXTAREA|SELECT/.test(event.target?.tagName)) return;
    if (event.code === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finish(true); }
    else if (['KeyX', 'KeyY', 'KeyZ'].includes(event.code)) {
      if ((state.reservedKeys || []).some((binding) => binding.split('+').at(-1) === event.code)) return;
      event.preventDefault();
      state.axis = event.code.slice(-1);
      if (drag.kind === 'gizmo') transform.axis = state.axis;
      callbacks.axis?.(state.axis);
    }
  }
  let modifiers = {};
  const trackModifiers = (event) => { modifiers = { shiftKey: event.shiftKey, ctrlKey: event.ctrlKey }; };
  function finishAnchorClick(cancel) {
    if (!pendingAnchor) return;
    const pending = pendingAnchor;
    pendingAnchor = null;
    controls.enabled = pending.previousControls;
    if (canvas.hasPointerCapture(pending.event.pointerId)) canvas.releasePointerCapture(pending.event.pointerId);
    if (!cancel) {
      state.selection = pending.clickSelection;
      callbacks.select?.(state.selection);
    }
    render();
  }
  function finishBox(cancel) {
    if (!box) return;
    const previous = box;
    box = null;
    marquee.style.display = 'none';
    controls.enabled = previous.previousControls;
    if (canvas.hasPointerCapture(previous.pointerId)) canvas.releasePointerCapture(previous.pointerId);
    if (cancel) return;
    const rect = canvas.getBoundingClientRect();
    const minX = Math.min(previous.x, previous.endX ?? previous.x), maxX = Math.max(previous.x, previous.endX ?? previous.x);
    const minY = Math.min(previous.y, previous.endY ?? previous.y), maxY = Math.max(previous.y, previous.endY ?? previous.y);
    const selected = state.path.points.flatMap((p, index) => {
      const projected = displayed(state.path, p.position).project(camera);
      const x = rect.left + (projected.x + 1) * rect.width / 2, y = rect.top + (1 - projected.y) * rect.height / 2;
      return projected.z >= -1 && projected.z <= 1 && x >= minX && x <= maxX && y >= minY && y <= maxY ? [index] : [];
    });
    const all = [...new Set([...(previous.additive ? indices() : []), ...selected])];
    state.selection = { index: all.at(-1) ?? 0, part: 'position', indices: all };
    callbacks.select?.(state.selection);
    render();
  }
  const cancel = () => { finishAnchorClick(true); finishBox(true); finish(true); };
  const lostCapture = (event) => {
    if (pendingAnchor?.event.pointerId === event.pointerId) finishAnchorClick(true);
    if (drag?.pointerId === event.pointerId) finish(true);
    if (box?.pointerId === event.pointerId) finishBox(true);
  };
  const gizmoStart = () => begin('gizmo');
  const gizmoChange = () => { if (!updating && drag?.kind === 'gizmo') move(target.position, modifiers); };
  const gizmoEnd = () => { if (drag?.kind === 'gizmo') finish(); };
  transform.addEventListener('mouseDown', gizmoStart);
  transform.addEventListener('objectChange', gizmoChange);
  transform.addEventListener('mouseUp', gizmoEnd);
  canvas.addEventListener('pointerdown', down, true);
  canvas.addEventListener('pointermove', pointerMove, true);
  canvas.addEventListener('pointerup', up, true);
  canvas.addEventListener('pointercancel', cancel, true);
  canvas.addEventListener('lostpointercapture', lostCapture);
  window.addEventListener('pointermove', trackModifiers, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', cancel);
  return {
    focus() {
      const path = state.path;
      if (!path || validateParticlePath(path).length) return;
      const bounds = new THREE.Box3();
      path.points.forEach((p) => {
        bounds.expandByPoint(displayed(path, p.position));
        if (path.segmentType === 'BEZIER') {
          bounds.expandByPoint(displayed(path, plain(vector(p.position).add(vector(p.inHandle)))));
          bounds.expandByPoint(displayed(path, plain(vector(p.position).add(vector(p.outHandle)))));
        }
      });
      const sampler = buildPathSampler(path);
      for (let i = 0; i <= 100; i++) bounds.expandByPoint(vector(evaluateParticlePath(path,
        i / 100 * (path.playPeriodTicks > 0 ? path.playPeriodTicks : state.lifetime || 40), state.lifetime || 40, sampler, state.birth).position).add(origin()));
      const center = bounds.getCenter(new THREE.Vector3());
      const radius = Math.max(0.5, bounds.getSize(new THREE.Vector3()).length() * 0.5);
      const fov = Math.min(THREE.MathUtils.degToRad(camera.fov), 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect));
      const direction = camera.position.clone().sub(controls.target).normalize();
      camera.position.copy(center).addScaledVector(direction, radius / Math.sin(fov / 2) * 1.2);
      controls.target.copy(center);
      controls.update();
    },
    setState(next) {
      if (pendingAnchor && (next.owner !== state.owner || !next.editing || !next.visible)) finishAnchorClick(true);
      if (box && (next.owner !== state.owner || !next.editing || !next.visible)) finishBox(true);
      if (drag && (next.owner !== state.owner || !next.editing || !next.visible)) finish(true);
      state = next;
      if (!drag) render();
    },
    cancel,
    dispose() {
      cancel();
      marquee.remove();
      canvas.removeEventListener('pointerdown', down, true);
      canvas.removeEventListener('pointermove', pointerMove, true);
      canvas.removeEventListener('pointerup', up, true);
      canvas.removeEventListener('pointercancel', cancel, true);
      canvas.removeEventListener('lostpointercapture', lostCapture);
      window.removeEventListener('pointermove', trackModifiers, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', cancel);
      transform.dispose();
      scene.remove(transform.getHelper(), target, group);
      clear();
    }
  };
}
