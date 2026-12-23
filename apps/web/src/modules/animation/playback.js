import { createGeneratorPreviewRuntime } from '../generator/preview-simulation.js';
import { normalizeGeneratorProject } from '../generator/defaults.js';
import { withPreviewRandom } from '../preview/random-context.js';
import { writesAt,driverAt, vector } from './score.js';
import { emitterSpace, sampleSpaces } from './space.ts';
import { displayMotionInputs } from './display-motion.ts';
import { Matrix4, Vector3 } from 'three';

// 可见点可能增减，不能按合并后的数组下标匹配上一帧。
export function interpolatePlaybackPoints(points, previous) {
  const prior = new Map();
  for (const p of previous) if (p.compositionKey != null) prior.set(p.compositionKey,p);
  return points.map(p => {
    const last = prior.get(p.compositionKey);
    return last ? {...p,prevX:last.x,prevY:last.y,prevZ:last.z,prevSize:last.size} : p;
  });
}

export function createPlayback(project, score, createComposition) {
  let cursor = -1, sampled=false;
  const players = new Map();
  const gates=new Map();
  const frames = new Map();
  let weight = 0;
  const enabled = entry => !score.lineage.get(entry.clip.branch)?.some(b => !gates.get(b.id));
  function advance(entry, tick, states, display, pose) {
    const { clip, asset, start, life } = entry, age = tick - start;
    if (age < 0 || life===0 || !enabled(entry)) return;
    const active = !!pose;
    let player = players.get(clip.id);
    if (!player && !active && age >= life) return;
    const writes = active ? writesAt(project, entry, age,states) : {};
    if (!player) {
      const seed = [...clip.id].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0) | 0, 173);
      player = { seed, points: [], variables: {}, active: true };
      if (asset.type === 'generator') {
        player.source = normalizeGeneratorProject(entry.source);
        player.localParticles = emitterSpace(entry) === 'LOCAL';
        if (Number.isFinite(life)) player.source.rootLifecycle.maxTick = life;
        player.runtime = createGeneratorPreviewRuntime({ seed });
      } else if (asset.type === 'composition') {
        player.frame = withPreviewRandom(seed, () => createComposition(entry.source, life, writes, entry.release));
      }
      players.set(clip.id, player);
    }
    player.active = active;
    const previousMatrix = player.matrix;
    if (active) {
      player.position = pose.position;
      if (player.localParticles || player.frame) player.matrix = new Matrix4().fromArray(pose.matrix);
    }
    if (asset.type === 'display') {
      player.nodes = pose?.nodes ?? [];
      return;
    }
    if (player.runtime) {
      if (!active && !player.runtime.hasPendingParticles() && age > life) { player.points=[];return; }
      const moving = !!(entry.path || clip.orbit || clip.bindings?.length);
      player.runtime.step(player.source, 1, { active, writes,
        position: player.localParticles ? vector() : player.position ?? vector(), worldBirths: moving && !player.localParticles });
      if(display){
        const world = player.matrix && new Vector3();
        player.points = player.runtime.snapshot(player.source).map(p => {
          const point = { ...p };
          if (point.displayEmission) point.clipId = clip.id;
          if (world) {
            // 插值的两端都是局部坐标，分别用各自 tick 的发射器姿态转到世界空间。
            Object.assign(point, world.set(p.x, p.y, p.z).applyMatrix4(player.matrix));
            world.set(p.prevX, p.prevY, p.prevZ).applyMatrix4(previousMatrix ?? player.matrix);
            point.prevX = world.x;
            point.prevY = world.y;
            point.prevZ = world.z;
          }
          return point;
        });
      }
      player.variables = player.runtime.getVariables();
    } else if (age < life + entry.release) {
      const visible = active || (age >= life && player.matrix);
      const frame = withPreviewRandom(player.seed + age, () => player.frame(age, writes, !!visible && display));
      player.variables = frame.variables;
      if(display)player.points = visible ? frame.points.map(p => ({ ...p, scaleX:p.size, scaleY:p.size, compositionKey:`${clip.id}:${p.pointIndex}`,
        ...new Vector3(p.x, p.y, p.z).applyMatrix4(player.matrix) })) : [];
    } else player.points = [];
  }
  return { seek(tick, yieldNow) {
    if (score.errors.length) return { points: [], instances: [], displays: [] };
    if (frames.has(tick)) return frames.get(tick);
    if (tick < cursor || tick === cursor && !sampled) { players.clear();gates.clear(); cursor = -1; }
    while (cursor < tick) {
      cursor++;
      const states=new Set(score.entries.filter(e=>e.clip.publicState && players.get(e.clip.id)?.active && cursor<e.stop).map(e=>e.clip.id));
      for(const b of project.branches||[])if(b.condition && score.starts.get(b.id)===cursor)
        gates.set(b.id,String(driverAt(project,b.condition.source,cursor,states))===String(b.condition.equals));
      sampled=cursor===tick;
      const poses = sampleSpaces(score.entries, cursor, enabled);
      for (const entry of score.entries) advance(entry, cursor,states,sampled,poses.get(entry.clip.id));
      if (cursor < tick && yieldNow?.()) return null;
    }
    const frame = { points: [...players.values()].flatMap(p => p.points),
      motionEntries: displayMotionInputs(score.entries, tick, enabled),
      displays: [...players].flatMap(([clipId,p]) => (p.nodes ?? []).map(node => ({ ...node, clipId }))),
      instances: [...players].filter(([,p]) => p.position).map(([id,p]) => ({
      id, active: p.active, position: p.position, variables: p.variables, count: p.nodes?.length ?? p.points.length,
      ...(p.nodes && { nodes: p.nodes })
    })) };
    const size = frame.points.length + frame.instances.length + frame.displays.length + 1;
    if (size <= 20000) {
      frames.set(tick,frame); weight += size;
      while (weight > 20000 || frames.size > 60) {
        const [key,old] = frames.entries().next().value;
        frames.delete(key); weight -= old.points.length + old.instances.length + old.displays.length + 1;
      }
    }
    return frame;
  } };
}
