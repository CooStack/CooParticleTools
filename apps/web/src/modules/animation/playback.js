import { createGeneratorPreviewRuntime } from '../generator/preview-simulation.js';
import { normalizeGeneratorProject } from '../generator/defaults.js';
import { withPreviewRandom } from '../preview/random-context.js';
import { positionAt, writesAt,driverAt } from './score.js';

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
  function advance(entry, tick, states, display) {
    const { clip, asset, start, life } = entry, age = tick - start;
    if (age < 0 || life===0 || score.lineage.get(clip.branch)?.some(b=>!gates.get(b.id))) return;
    const active = age < life;
    let player = players.get(clip.id);
    const writes = active ? writesAt(project, entry, age,states) : {};
    if (!player) {
      const seed = [...clip.id].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0) | 0, 173);
      player = { seed, points: [], variables: {}, active: true };
      if (asset.type === 'generator') {
        player.source = normalizeGeneratorProject(entry.source);
        if (Number.isFinite(life)) player.source.rootLifecycle.maxTick = life;
        player.runtime = createGeneratorPreviewRuntime({ seed });
      } else {
        player.frame = withPreviewRandom(seed, () => createComposition(entry.source, life, writes, entry.release));
      }
      players.set(clip.id, player);
    }
    player.active = active;
    if (active || player.runtime) player.position = positionAt(entry, Math.min(age, life));
    if (player.runtime) {
      if (!active && !player.runtime.hasPendingParticles() && age > life) { player.points=[];return; }
      player.runtime.step(player.source, 1, { active, writes, position: player.position, worldBirths: !!entry.path });
      if(display){
        player.points = player.runtime.snapshot(player.source).map(p=>({...p}));
      }
      player.variables = player.runtime.getVariables();
    } else if (active || age < life + entry.release) {
      const frame = withPreviewRandom(player.seed + age, () => player.frame(age, writes, display));
      player.variables = frame.variables;
      if(display)player.points = frame.points.map(p => ({ ...p, scaleX:p.size, scaleY:p.size, compositionKey:`${clip.id}:${p.pointIndex}`,
        x: p.x + player.position.x, y: p.y + player.position.y, z: p.z + player.position.z }));
    } else player.points = [];
  }
  return { seek(tick, yieldNow) {
    if (score.errors.length) return { points: [], instances: [] };
    if (frames.has(tick)) return frames.get(tick);
    if (tick < cursor || tick === cursor && !sampled) { players.clear();gates.clear(); cursor = -1; }
    while (cursor < tick) {
      cursor++;
      const states=new Set(score.entries.filter(e=>e.clip.publicState && players.has(e.clip.id) && cursor<e.stop).map(e=>e.clip.id));
      for(const b of project.branches||[])if(b.condition && score.starts.get(b.id)===cursor)
        gates.set(b.id,String(driverAt(project,b.condition.source,cursor,states))===String(b.condition.equals));
      sampled=cursor===tick;
      for (const entry of score.entries) advance(entry, cursor,states,sampled);
      if (cursor < tick && yieldNow?.()) return null;
    }
    const frame = { points: [...players.values()].flatMap(p => p.points), instances: [...players].map(([id,p]) => ({
      id, active: p.active, position: p.position, variables: p.variables, count: p.points.length
    })) };
    const size = frame.points.length + frame.instances.length + 1;
    if (size <= 20000) {
      frames.set(tick,frame); weight += size;
      while (weight > 20000 || frames.size > 60) {
        const [key,old] = frames.entries().next().value;
        frames.delete(key); weight -= old.points.length + old.instances.length + 1;
      }
    }
    return frame;
  } };
}
