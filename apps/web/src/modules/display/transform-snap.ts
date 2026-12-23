import { Matrix4, type Quaternion, type Vector3 } from 'three';

export type TransformMode = 'position' | 'rotation' | 'scale' | 'pivot';
const coarse = { step: 0.1, degrees: 15 };
const fine = { step: 0.01, degrees: 1 };

export function transformSnap(keys: { ctrlKey: boolean; shiftKey: boolean }) {
  return keys.shiftKey ? fine : keys.ctrlKey ? coarse : null;
}

export function snapHint(mode: TransformMode) {
  function label(snap: typeof coarse) {
    if (mode === 'rotation') return `${snap.degrees}°`;
    return mode === 'scale' ? `${snap.step}×` : snap.step;
  }
  return `拖动吸附：Ctrl ${label(coarse)} · Shift ${label(fine)}`;
}

// 手柄在 position + pivot，吸附的是所编辑的量，不能把另一项的偏移计入网格。
export function snapTranslation(value: Vector3, axes: string, step: number, local: Quaternion | null,
  parent: Matrix4, pivot: boolean) {
  const toGrid = local ? new Matrix4().makeRotationFromQuaternion(local).transpose() : parent.clone();
  if (pivot) toGrid.setPosition(0, 0, 0);
  if (toGrid.determinant() === 0) return value;
  value.applyMatrix4(toGrid);
  for (const key of ['x', 'y', 'z'] as const) {
    if (axes.includes(key.toUpperCase())) value[key] = Math.round(value[key] / step) * step;
  }
  return value.applyMatrix4(toGrid.invert());
}
