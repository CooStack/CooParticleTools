import { id } from './score.js';

const clone = value => JSON.parse(JSON.stringify(value));
const maxTick = 2147483646;

export function snapTick(tick, duration, targets, min, max, tolerance) {
  const result = Math.max(min, Math.min(max, Math.round(tick)));
  let best = tolerance, match = null;
  for (const target of targets) {
    for (const edge of duration ? [0, duration] : [0]) {
      const start = target - edge, distance = Math.abs(start - tick);
      if (Number.isInteger(start) && start >= min && start <= max && distance <= best) {
        if (match && best === distance) continue;
        best = distance; match = { start, guide: target };
      }
    }
  }
  return match || { start: result, guide: null };
}

export function clipSnapshot(project, entries, ids) {
  const keys = new Set(ids);
  const clips = entries.filter(e => keys.has(e.clip.id) && Number.isFinite(e.start)).sort((a,b) => a.start-b.start);
  if (clips.length !== keys.size || !clips.length) return null;
  const start = Math.min(...clips.map(e => e.start));
  return clone({ start, clips: clips.map(e => ({ clip: e.clip, start: e.start })),
    variables: project.variables.filter(v => keys.has(v.owner)) });
}

export function duplicateClips(snapshot, placements, score) {
  const { clips: rows, variables } = clone(snapshot);
  const clipIds = new Map(rows.map(({ clip }) => [clip.id, id()]));
  const variableIds = new Map(variables.map(v => [v.id, id()]));
  const shifts = new Map();
  const clips = rows.map(({ clip, start: original }) => {
    const dest = placements.get(clip.id);
    const start = dest.start - score.starts.get(dest.branch), end = start + clip.end - clip.start;
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(end) ||
      dest.start + end - start > maxTick || dest.start >= (score.limits.get(dest.branch) ?? Infinity)) return null;
    shifts.set(clip.id, dest.start - original);
    clip.id = clipIds.get(clip.id); clip.branch = dest.branch; clip.start = start; clip.end = end;
    delete clip.link;
    for (const path of [clip.localPath, clip.savedLocalPath]) if (path) path.id = id();
    for (const write of clip.writes) {
      const state = write.driver?.startsWith('state:') && clipIds.get(write.driver.slice(6));
      if (state) write.driver = `state:${state}`;
      else if (variableIds.has(write.driver)) write.driver = variableIds.get(write.driver);
    }
    return clip;
  });
  if (clips.includes(null)) return null;
  for (const v of variables) {
    const delta = shifts.get(v.owner);
    const shift = keys => keys.map(k => ({ ...k, id: id(), tick: k.tick + delta })).filter(k => k.tick >= 0 && k.tick <= maxTick);
    v.keys = shift(v.keys);
    if (v.axisKeys) for (const axis of Object.keys(v.axisKeys)) v.axisKeys[axis] = shift(v.axisKeys[axis]);
    v.id = variableIds.get(v.id); v.owner = clipIds.get(v.owner);
  }
  return { clips, variables };
}
