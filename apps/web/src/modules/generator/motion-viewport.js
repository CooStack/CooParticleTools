import { ArrowHelper, BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Vector3 } from 'three';

export function createMotionViewport(scene) {
  const group = new Group();
  group.name = 'emitter-velocity-overlay';
  scene.add(group);
  const direction = new Vector3();
  const arrow = new ArrowHelper(new Vector3(1, 0, 0), new Vector3(), 1, 0x67d8ff);
  arrow.name = 'emitter-velocity-direction';
  const cube = new BoxGeometry();
  const box = new LineSegments(new EdgesGeometry(cube), new LineBasicMaterial({ color: 0xdb86ed }));
  cube.dispose();
  box.name = 'emitter-velocity-random';
  for (const visual of [arrow.line, arrow.cone, box]) {
    visual.material.depthTest = false;
    visual.material.depthWrite = false;
    visual.material.transparent = true;
    visual.renderOrder = 12;
  }
  group.add(arrow, box);
  group.visible = false;

  return {
    setState(state) {
      group.visible = Boolean(state);
      if (!state) return;
      const { position, direction: velocity, random } = state;
      group.position.set(position.x, position.y, position.z);
      direction.set(velocity.x, velocity.y, velocity.z);
      const length = direction.length();
      arrow.visible = length > 0;
      if (arrow.visible) {
        arrow.setDirection(direction.clone().divideScalar(length));
        const headLength = Math.min(length * 0.3, 0.18);
        arrow.setLength(length, headLength, headLength * 0.65);
      }
      box.position.copy(direction);
      box.scale.set(Math.abs(random.x), Math.abs(random.y), Math.abs(random.z));
      box.visible = box.scale.lengthSq() > 0;
    },
    dispose() {
      scene.remove(group);
      arrow.dispose();
      box.geometry.dispose();
      box.material.dispose();
    }
  };
}
