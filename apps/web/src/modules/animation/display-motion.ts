import type { EvaluatedNode, Vec3 } from '../display/scene.ts';
import { evaluateEmittedDisplay, type EmittedPoint } from '../generator/display-preview.ts';
import { actionAt, sampleSpaces, type SpaceEntry } from './space.ts';

type Birth = EmittedPoint & { clipId: string; prevX: number; prevY: number; prevZ: number };

// 在整帧锁定分支判定和依赖。仅重算带动作或空间关系的实例，普通路径仍走粒子的直线插值。
export function displayMotionInputs(entries: SpaceEntry[], tick: number, enabled: (entry: SpaceEntry) => boolean) {
  const targets = entries.filter(entry => {
    if (entry.asset.type !== 'display' || tick <= entry.start || tick >= entry.start + entry.life || !enabled(entry)) return false;
    const { clip } = entry;
    const age = tick - entry.start;
    return actionAt(clip, age - 1).actionId || actionAt(clip, age).actionId || clip.bindings?.length ||
      clip.members || (clip.orbit?.facing && clip.orbit.facing !== 'fixed');
  });
  if (targets.length) return { entries: entries.filter(enabled), targets, tick };
}

// 只求两个已提交 tick 之间的姿态。重采样局部动作再合成层级，才能保留整圈旋转、轴心和保持帧。
export function displayMotion(inputs: ReturnType<typeof displayMotionInputs>, births: Birth[], camera: Vec3) {
  const animated = births.filter(point => point.displayEmission.action);
  if (!inputs && !animated.length) return;
  return (alpha: number, draw: (clipId: string, node: EvaluatedNode) => void) => {
    if (inputs) {
      const { entries, tick, targets } = inputs;
      for (const [clipId, pose] of sampleSpaces(entries, tick - 1 + alpha, undefined, targets)) {
        if (pose.nodes) for (const node of pose.nodes) draw(clipId, node);
      }
    }
    for (const point of animated) {
      const sample = {
        ...point, displayTick: point.displayTick - 1 + alpha,
        x: point.prevX + (point.x - point.prevX) * alpha,
        y: point.prevY + (point.y - point.prevY) * alpha,
        z: point.prevZ + (point.z - point.prevZ) * alpha
      };
      for (const node of evaluateEmittedDisplay(sample, camera)) draw(point.clipId, node);
    }
  };
}
