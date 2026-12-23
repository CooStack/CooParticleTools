import { Euler, Matrix4, Vector3, MathUtils } from 'three';
import { evaluateScene, type DisplayProject, type Vec3 } from '../display/scene.ts';

export interface EmittedPoint extends Vec3 {
  displayEmission: { asset: { project: DisplayProject }; rotation: Vec3; scale: Vec3; action: string };
  displayTick: number;
  displayKey: string;
}

export function evaluateEmittedDisplay(point: EmittedPoint, camera?: Vec3) {
  const { rotation, scale, asset, action } = point.displayEmission;
  const { degToRad } = MathUtils;
  const rootMatrix = new Matrix4().makeRotationFromEuler(new Euler(
    degToRad(rotation.x), degToRad(rotation.y), degToRad(rotation.z)
  )).scale(new Vector3(scale.x, scale.y, scale.z)).setPosition(point.x, point.y, point.z).toArray();
  return evaluateScene(asset.project, point.displayTick, action, { rootMatrix, camera })
    .map(node => ({ ...node, id: `${point.displayKey}:${node.id}` }));
}
