import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const pivots = {
  CENTER: Object.freeze([0, 0]),
  TOP_LEFT: Object.freeze([-1, 1]),
  TOP: Object.freeze([0, 1]),
  TOP_RIGHT: Object.freeze([1, 1]),
  LEFT: Object.freeze([-1, 0]),
  RIGHT: Object.freeze([1, 0]),
  BOTTOM_LEFT: Object.freeze([-1, -1]),
  BOTTOM: Object.freeze([0, -1]),
  BOTTOM_RIGHT: Object.freeze([1, -1])
};

export function particleScalePivotOffset(name) {
  return Object.hasOwn(pivots, name) ? pivots[name] : pivots.CENTER;
}

export function particleRadians(value) {
  const numeric = Number(value);
  return (Number.isFinite(numeric) ? numeric : 0) * Math.PI / 180;
}

export function createParticleQuadTransform() {
  const motion = new Vector3();
  const axisX = new Vector3();
  const axisY = new Vector3();
  const axisZ = new Vector3();
  const centerOffset = new Vector3();
  const basis = new Matrix4();
  const euler = new Euler();
  const previous = new Quaternion();

  function setEuler(target, value) {
    return target.setFromEuler(euler.set(particleRadians(value.pitch), particleRadians(value.yaw), particleRadians(value.roll), 'XYZ'));
  }

  function orientation(target, point, position, cameraPosition, cameraQuaternion, alpha = 1) {
    const mode = point.billboardMode || 'face_camera';
    const roll = particleRadians(point.roll);
    if (mode === 'face_camera') {
      return target.copy(cameraQuaternion).multiply(previous.setFromAxisAngle(axisZ.set(0, 0, 1), roll));
    }
    if (point.pathRotation) {
      setEuler(target, point.pathRotation);
      if (point.prevPathRotation && alpha < 1) {
        return target.slerp(setEuler(previous, point.prevPathRotation), 1 - alpha);
      }
      return target;
    }
    motion.set(point.x - (point.prevX ?? point.x), point.y - (point.prevY ?? point.y), point.z - (point.prevZ ?? point.z));
    const distanceSquared = motion.lengthSq();
    const follows = point.followMotion && Number.isFinite(distanceSquared) && distanceSquared > 1e-12;
    if (mode === 'axis_billboard') {
      if (follows) axisY.copy(motion).normalize();
      else {
        axisY.set(Number(point.axis?.x ?? 0), Number(point.axis?.y ?? 1), Number(point.axis?.z ?? 0));
        if (!(axisY.lengthSq() > 1e-12)) axisY.set(0, 1, 0);
        axisY.normalize();
      }
      axisZ.copy(cameraPosition).sub(position);
      axisZ.addScaledVector(axisY, -axisZ.dot(axisY));
      if (axisZ.lengthSq() <= 1e-12) {
        const reference = Math.abs(axisY.y) < 0.9 ? axisX.set(0, 1, 0) : axisX.set(1, 0, 0);
        axisZ.copy(axisY).cross(reference);
      }
      axisX.copy(axisZ).cross(axisY).normalize().applyAxisAngle(axisY, roll);
    } else if (follows) {
      axisY.copy(motion).normalize();
      axisX.set(motion.z, 0, -motion.x);
      if (axisX.lengthSq() === 0) axisX.set(1, 0, 0);
      axisX.normalize().applyAxisAngle(axisY, roll);
    } else {
      return setEuler(target, point);
    }
    axisZ.copy(axisX).cross(axisY).normalize();
    return target.setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ));
  }

  function center(position, scale, rotation, scalePivot) {
    const [x, y] = particleScalePivotOffset(scalePivot);
    if (x || y) {
      centerOffset.set(-x * scale.x * 0.5, -y * scale.y * 0.5, 0).applyQuaternion(rotation);
      position.add(centerOffset);
    }
    return position;
  }

  return { orientation, center };
}
