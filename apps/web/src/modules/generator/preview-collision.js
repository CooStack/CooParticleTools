import { Box3, Euler, MathUtils, Quaternion, Ray, Vector3 } from 'three';
import { parseGeneratorVectorLiteral } from './bindings.js';

const axes = ['x', 'y', 'z'];
const contactOffset = 1e-6;
const blockBoundsCache = new WeakMap();

export const COLLISION_SNAP_DEFAULTS = Object.freeze({ move: 0.5, angle: 15, scale: 0.125 });

export function collisionBlockQuaternion(rotation, target = new Quaternion()) {
  const { x = 0, y = 0, z = 0 } = rotation || {};
  return target.setFromEuler(new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z)));
}

export function normalizePreviewCollisionBlock(block) {
  const center = parseGeneratorVectorLiteral(block?.center, { x: 0, y: -1, z: 0 });
  const size = parseGeneratorVectorLiteral(block?.size, { x: 8, y: 1, z: 8 });
  const rotation = parseGeneratorVectorLiteral(block?.rotation);
  for (const axis of axes) size[axis] = Math.max(0.01, size[axis]);
  return { id: String(block?.id || ''), center, size, rotation };
}

export function createPreviewCollisionScene(blocks, emitters) {
  if (!Array.isArray(blocks) || !blocks.length) return null;
  let bounds = blockBoundsCache.get(blocks);
  if (!bounds) {
    bounds = blocks.map(({ center, size, rotation }) => {
      const position = new Vector3(center.x, center.y, center.z);
      const dimensions = new Vector3(size.x, size.y, size.z);
      const rotated = rotation && axes.some((axis) => rotation[axis] !== 0);
      const orientation = rotated ? collisionBlockQuaternion(rotation) : null;
      return {
        box: new Box3().setFromCenterAndSize(rotated ? new Vector3() : position, dimensions),
        position, orientation, inverse: orientation?.clone().invert()
      };
    });
    blockBoundsCache.set(blocks, bounds);
  }
  // CPU collision follows the combined sign filter used by the Kotlin exporter.
  const cpuCards = emitters.filter((card) => card.enabled !== false && !card.cparticleEnabled && card.physics?.collision);
  const cpuAll = cpuCards.some((card) => !card.physics.collisionTargets?.length);
  const cpuSigns = new Set(cpuCards.flatMap((card) => card.physics.collisionTargets || []));
  const ray = new Ray();
  const hit = new Vector3();
  const localVelocity = new Vector3();
  const normal = new Vector3();
  const worldPosition = new Vector3();

  function move(particle) {
    const { pos, vel } = particle;
    if (particle.cparticleEnabled ? !particle.card.physics?.collision : !cpuAll && !cpuSigns.has(particle.sign)) return false;
    let time = 1;
    // Resolve up to three independent face normals in one tick.
    for (let contact = 0; contact < 3 && time > contactOffset; contact++) {
      let first = time;
      let face;
      for (const bound of bounds) {
        const { box, position, inverse } = bound;
        const origin = ray.origin.copy(pos);
        localVelocity.copy(vel);
        if (inverse) {
          origin.sub(position).applyQuaternion(inverse);
          localVelocity.applyQuaternion(inverse);
        }
        ray.direction.copy(localVelocity).normalize();
        if (axes.every((axis) => origin[axis] > box.min[axis] && origin[axis] < box.max[axis])) {
          for (const axis of axes) {
            for (const side of ['min', 'max']) {
              const edge = box[side][axis];
              const depth = Math.abs(edge - origin[axis]);
              if (!face || first !== 0 || depth < face.depth) face = { axis, side, edge, depth, bound };
              first = 0;
            }
          }
          continue;
        }
        if (ray.direction.lengthSq() === 0 || !ray.intersectBox(box, hit)) continue;
        for (const axis of axes) {
          if (localVelocity[axis] === 0) continue;
          const side = localVelocity[axis] > 0 ? 'min' : 'max';
          const edge = box[side][axis];
          if (Math.abs(hit[axis] - edge) > contactOffset) continue;
          const t = (edge - origin[axis]) / localVelocity[axis];
          if (t < 0 || t > first || (t === first && face)) continue;
          first = t;
          face = { axis, side, edge, depth: 0, bound };
        }
      }
      for (const axis of axes) pos[axis] += vel[axis] * first;
      if (!face) return true;
      const outward = face.side === 'min' ? -1 : 1;
      const { orientation, inverse, position } = face.bound;
      if (orientation) {
        worldPosition.copy(pos).sub(position).applyQuaternion(inverse);
        worldPosition[face.axis] = face.edge + outward * contactOffset;
        worldPosition.applyQuaternion(orientation).add(position);
        Object.assign(pos, { x: worldPosition.x, y: worldPosition.y, z: worldPosition.z });
        normal.set(0, 0, 0);
        normal[face.axis] = outward;
        normal.applyQuaternion(orientation);
        const speed = normal.dot(vel);
        if (speed < 0) for (const axis of axes) vel[axis] -= normal[axis] * speed;
      } else {
        pos[face.axis] = face.edge + outward * contactOffset;
        if (vel[face.axis] * outward < 0) vel[face.axis] = 0;
      }
      time -= first;
    }
    return true;
  }
  return { move };
}
