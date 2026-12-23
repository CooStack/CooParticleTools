import * as THREE from "three";
import { affineElements } from "../affine-transform.ts";

export { affineKotlin } from "../affine-transform.ts";

export function readAffineMatrix(values: unknown) {
    return new THREE.Matrix4().fromArray(affineElements(values));
}

export function matrixFromPointMapping(map: (point: THREE.Vector3Like) => THREE.Vector3Like) {
    const origin = new THREE.Vector3().copy(map({ x: 0, y: 0, z: 0 }));
    const axes = (["x", "y", "z"] as const).map((axis) => {
        const point = { x: 0, y: 0, z: 0 };
        point[axis] = 1;
        return new THREE.Vector3().copy(map(point)).sub(origin);
    });
    return new THREE.Matrix4().makeBasis(axes[0], axes[1], axes[2]).setPosition(origin);
}

export function worldDeltaToLocalMatrix(delta: THREE.Matrix4, localToWorld: THREE.Matrix4, initial = new THREE.Matrix4()) {
    if (Math.abs(localToWorld.determinant()) < 1e-12) return null;
    return localToWorld.clone().invert().multiply(delta).multiply(localToWorld).multiply(initial);
}
