import * as THREE from "three";

export function readAffineMatrix(values) {
    return Array.isArray(values) && values.length === 16 && values.every(Number.isFinite)
        ? new THREE.Matrix4().fromArray(values) : new THREE.Matrix4();
}

export function matrixFromPointMapping(map) {
    const origin = new THREE.Vector3().copy(map({ x: 0, y: 0, z: 0 }));
    const axes = ["x", "y", "z"].map((axis) => {
        const point = { x: 0, y: 0, z: 0 };
        point[axis] = 1;
        return new THREE.Vector3().copy(map(point)).sub(origin);
    });
    return new THREE.Matrix4().makeBasis(...axes).setPosition(origin);
}

export function worldDeltaToLocalMatrix(delta, localToWorld, initial = new THREE.Matrix4()) {
    if (Math.abs(localToWorld.determinant()) < 1e-12) return null;
    return localToWorld.clone().invert().multiply(delta).multiply(localToWorld).multiply(initial);
}

export function affineKotlin(values, format) {
    const m = readAffineMatrix(values).elements;
    const rows = [0, 1, 2].map((row) =>
        `    it.${"xyz"[row]} = ${format(m[row])} * x + ${format(m[row + 4])} * y + ${format(m[row + 8])} * z + ${format(m[row + 12])}`);
    return [".pointsOnEach {", "    val x = it.x", "    val y = it.y", "    val z = it.z", ...rows, "}"].join("\n");
}
