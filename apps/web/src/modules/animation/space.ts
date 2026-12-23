import { Matrix4, Quaternion, Vector3 } from 'three';
import { evaluateScene, localMatrix as nodeMatrix, type DisplayProject, type EvaluatedNode, type Properties, type Vec3 } from '../display/scene.ts';
import { progressAt } from '../bezier/keyframe.ts';

export interface SpaceBinding {
  tick: number;
  target: string;
  nodeId?: string;
  sample?: boolean;
  worldOffset?: boolean;
  inheritRotation?: boolean;
  inheritScale?: boolean;
  stopWithTarget?: boolean;
  keepWorld?: boolean;
}
export interface Orbit {
  axis: Vec3;
  radius: number;
  radiusZ?: number;
  endRadius?: number;
  height?: number;
  startAngle: number;
  endAngle: number;
  handles?: number[];
  facing?: 'fixed' | 'movement' | 'center';
}
export interface MemberMotion {
  bindings?: SpaceBinding[];
  keys?: { tick: number; position: Vec3 }[];
  overrides?: { tick: number; until: number; values: Partial<Properties> }[];
}
export interface ClipMotion {
  actionId?: string;
  actions?: { tick: number; actionId: string }[];
  overrides?: Record<string, Partial<Properties>>;
  members?: Record<string, MemberMotion>;
  bindings?: SpaceBinding[];
  orbit?: Orbit;
  followParticles?: boolean;
}
interface Path { anchors: { point: Vec3; incoming: Vec3; outgoing: Vec3 }[] }
export interface SpaceEntry {
  clip: ClipMotion & { id: string; name: string; position: Vec3; pathStart: number; pathEnd: number };
  asset: { type: string };
  source: unknown;
  start: number;
  life: number;
  path?: Path;
}
type SpaceNode = EvaluatedNode & { independentMotion?: boolean };
export interface SpacePose { position: Vec3; matrix: number[]; nodes?: SpaceNode[] }
const vec = (p: Vec3) => new Vector3(p.x, p.y, p.z);
const plain = ({x, y, z}: Vector3): Vec3 => ({ x, y, z });
const position = (m: Matrix4) => new Vector3().setFromMatrixPosition(m);
const translation = (p: Vec3) => new Matrix4().makeTranslation(p.x, p.y, p.z);
export const latest = <T extends { tick: number }>(keys: T[] | undefined, age: number) =>
  keys?.reduce<T | undefined>((best, next) => next.tick <= age && (!best || next.tick > best.tick) ? next : best, undefined);

// 只有共享局部空间的素材才生成 Transformable 发射器。单卡 GPU 和旧片段标记都不能改变基类。
export function emitterSpace({ asset, source, clip }: SpaceEntry) {
  const generator = source as { sharedGpuSpace?: { enabled: boolean } } | undefined;
  if (asset.type !== 'generator' || generator?.sharedGpuSpace?.enabled !== true) return;
  return clip.followParticles === true ? 'LOCAL' : 'WORLD';
}

export function actionAt(clip: ClipMotion, age: number) {
  const action = latest(clip.actions, age);
  return { actionId: action ? action.actionId : clip.actionId, tick: age - (action?.tick ?? 0) };
}

export function samplePath(path: Path | undefined, progress: number, offset: Vec3 = { x: 0, y: 0, z: 0 }) {
  if (!path?.anchors?.length) return { ...offset };
  const nodes = path.anchors;
  const u = Math.max(0, Math.min(1, progress)) * (nodes.length - 1);
  const i = Math.max(0, Math.min(nodes.length - 2, Math.floor(u)));
  const a = nodes[i], b = nodes[i + 1] || a, t = u - i, s = 1 - t;
  const result = { ...offset };
  for (const k of ['x','y','z'] as const) result[k] += s ** 3 * a.point[k]
    + 3 * s * s * t * (a.point[k] + a.outgoing[k])
    + 3 * s * t * t * (b.point[k] + b.incoming[k]) + t ** 3 * b.point[k];
  return result;
}

export function validateSpaces(entries: SpaceEntry[]): string[] {
  const errors: string[] = [];
  const nodes = new Map<string, Set<string>>();
  const byId = new Map(entries.map(e => [e.clip.id, e]));
  const moments = new Set<number>();
  const tickOk = (t: number) => Number.isSafeInteger(t) && t >= 0;
  const validVector = (v: Vec3) => v && [v.x, v.y, v.z].every(Number.isFinite);
  for (const e of entries) {
    if (e.asset.type !== 'display') continue;
    const source = e.source as DisplayProject;
    try {
      const ids = new Set(evaluateScene(source, 0).map(n => n.id));
      nodes.set(e.clip.id, ids);
      for (const id of [...Object.keys(e.clip.members ?? {}), ...Object.keys(e.clip.overrides ?? {})]) {
        if (!ids.has(id) && !source.nodes.some(n => n.id === id)) errors.push(`${e.clip.name}：展示节点已失效 ${id}`);
      }
      for (const id of [e.clip.actionId, ...(e.clip.actions ?? []).map(a => a.actionId)]) {
        if (id && !source.actions.some(a => a.id === id)) errors.push(`${e.clip.name}：动作不存在 ${id}`);
      }
    } catch (error) {
      errors.push(`${e.clip.name}：${String(error)}`);
    }
  }
  let bound = false;
  for (const { clip, start, life } of entries) {
    const fail = (msg: string) => errors.push(`${clip.name} [${clip.id.slice(0, 8)}]：${msg}`);
    moments.add(start);
    if (Number.isFinite(life)) moments.add(start + life);
    function times(rows: { tick: number }[], name: string) {
      const ticks = rows.map(k => k.tick);
      if (!ticks.every(tickOk) || new Set(ticks).size !== ticks.length) fail(`${name}时间无效或重复`);
    }
    const orbit = clip.orbit;
    if (orbit && (!validVector(orbit.axis) || !vec(orbit.axis).lengthSq()
      || ![orbit.radius, orbit.startAngle, orbit.endAngle, orbit.height ?? 0, orbit.endRadius ?? 0, orbit.radiusZ ?? 0].every(Number.isFinite)
      || (orbit.handles && (orbit.handles.length !== 4 || !orbit.handles.every(Number.isFinite))))) fail('环绕轴、半径、角度或曲线无效');
    times(clip.actions ?? [], '动作');
    const members = Object.values(clip.members ?? {});
    for (const member of members) {
      times(member.keys ?? [], '成员关键帧');
      if (member.keys?.some(k => !validVector(k.position))) fail('成员坐标无效');
      if (member.overrides?.some(k => !tickOk(k.tick) || !tickOk(k.until) || k.until < k.tick)) fail('成员覆盖区间无效');
    }
    for (const row of [clip, ...members]) {
      times(row.bindings ?? [], '空间绑定');
      for (const b of row.bindings ?? []) {
        bound = true;
        moments.add(start + b.tick);
        if (!b.target) continue;
        if (!byId.has(b.target)) fail(`空间绑定目标不存在 ${b.target}`);
        else if (b.nodeId && !nodes.get(b.target)?.has(b.nodeId)) fail(`目标挂点不存在 ${b.nodeId}`);
      }
    }
  }
  // 只在依赖变化时检查，允许两个实例分时段交替跟随。
  if (bound && !errors.length) for (const moment of moments) {
    try { sampleSpaces(entries, moment); }
    catch (error) { errors.push(`第 ${moment} tick：${String(error)}`); break; }
  }
  return errors;
}

function orbitOffset(o: Orbit, fraction: number) {
  const t = progressAt({ interpolation: o.handles ? 'bezier' : 'linear', handles: o.handles }, fraction);
  const angle = (o.startAngle + (o.endAngle - o.startAngle) * t) * Math.PI / 180;
  const radius = o.radius + ((o.endRadius ?? o.radius) - o.radius) * t;
  const basis = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), vec(o.axis).normalize());
  return new Vector3(radius * Math.cos(angle), (o.height ?? 0) * t, (o.radiusZ ?? radius) * Math.sin(angle)).applyQuaternion(basis);
}
export function positionAt(entry: SpaceEntry, age: number) {
  const { clip, path } = entry;
  const t = (age - clip.pathStart) / (clip.pathEnd - clip.pathStart);
  const p = samplePath(path, t, clip.position);
  return clip.orbit ? plain(orbitOffset(clip.orbit, t).add(vec(p))) : p;
}
function localMatrix(entry: SpaceEntry, age: number) {
  const { orbit, pathStart, pathEnd } = entry.clip;
  const m = translation(positionAt(entry, age));
  if (!orbit?.facing || orbit.facing === 'fixed') return m;
  const t = Math.max(0, Math.min(1, (age - pathStart) / (pathEnd - pathStart)));
  const direction = orbit.facing === 'center' ? orbitOffset(orbit, t).negate()
    : orbitOffset(orbit, t + .0001).sub(orbitOffset(orbit, t - .0001));
  if (!direction.lengthSq()) return m;
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), direction.normalize());
  return m.multiply(new Matrix4().makeRotationFromQuaternion(q));
}

function sceneAt(entry: SpaceEntry, age: number, root: Matrix4) {
  const { clip } = entry;
  const { actionId, tick } = actionAt(clip, age);
  const overrides = { ...clip.overrides };
  for (const [id, member] of Object.entries(clip.members ?? {})) {
    for (const row of member.overrides ?? []) if (row.tick <= age && age <= row.until) {
      overrides[id] = { ...overrides[id], ...row.values };
    }
  }
  return evaluateScene(entry.source as DisplayProject, tick, actionId || null, { rootMatrix: root.toArray(), overrides });
}

function inherit(parent: Matrix4, binding: SpaceBinding) {
  if (binding.inheritRotation !== false && binding.inheritScale !== false) return parent;
  const p = position(parent), s = new Vector3().setFromMatrixScale(parent), q = new Quaternion();
  if (binding.inheritRotation !== false && parent.determinant() !== 0) parent.decompose(p, q, s);
  if (binding.inheritScale === false) s.setScalar(1);
  return new Matrix4().compose(p, q, s);
}
function combine(parent: Matrix4, local: Matrix4, worldOffset?: boolean) {
  const world = parent.clone().multiply(local);
  return worldOffset ? world.setPosition(position(parent).add(position(local))) : world;
}
function moveMember(member: MemberMotion, age: number, start: number, world: Matrix4) {
  let from = position(world), at = start;
  const next = Math.min(...(member.bindings ?? []).filter(b => b.tick > start).map(b => b.tick));
  for (const key of [...(member.keys ?? [])].sort((a, b) => a.tick - b.tick)) {
    if (key.tick < start || key.tick >= next) continue;
    if (key.tick > age) return world.setPosition(from.lerp(vec(key.position), (age - at) / (key.tick - at)));
    from = vec(key.position);
    at = key.tick;
  }
  return world.setPosition(from);
}

// 切换时的姿态只依赖切换 tick，不依赖上次播放位置。
export function sampleSpaces(entries: SpaceEntry[], tick: number, enabled: (entry: SpaceEntry) => boolean = () => true) {
  const byId = new Map(entries.map(e => [e.clip.id, e]));
  const cache = new Map<string, SpacePose | undefined>();
  const resolving = new Set<string>();
  const snapshots = new Map<string, Map<string, EvaluatedNode>>();
  function reference(e: SpaceEntry, b: SpaceBinding, age: number): Matrix4 | undefined {
    if (!b.target) return new Matrix4();
    const target = byId.get(b.target);
    if (!target || !enabled(target) || !target.life) return;
    const at = e.start + age;
    const end = target.start + target.life;
    if (at < target.start || (b.stopWithTarget && at >= end)) return;
    const sampleAt = b.sample ? Math.max(e.start + b.tick, target.start) : at;
    const pose = resolve(target, Math.min(sampleAt, end - 1));
    const matrix = b.nodeId ? pose?.nodes?.find(n => n.id === b.nodeId)?.worldMatrix : pose?.matrix;
    if (matrix) return inherit(new Matrix4().fromArray(matrix), b);
  }
  function transitionAge(e: SpaceEntry, b: SpaceBinding) {
    const target = byId.get(b.target);
    return target ? Math.max(b.tick, target.start - e.start) : b.tick;
  }
  function rootAt(e: SpaceEntry, age: number, b: SpaceBinding | null | undefined = latest(e.clip.bindings, age)): Matrix4 | undefined {
    const local = localMatrix(e, age);
    if (!b) return local;
    const parent = reference(e, b, age);
    if (!parent) return;
    if (!b.keepWorld) return combine(parent, local, b.worldOffset);
    const switched = transitionAge(e, b);
    const previous = rootAt(e, switched, latest(e.clip.bindings, b.tick - 1) ?? null);
    const start = reference(e, b, switched);
    if (!previous || !start) return;
    return parent.clone().multiply(start.invert()).multiply(previous).multiply(localMatrix(e, switched).invert()).multiply(local);
  }
  function membersAt(e: SpaceEntry, age: number, root: Matrix4) {
    const nodes: SpaceNode[] = sceneAt(e, age, root);
    if (!e.clip.members) return nodes;
    const changes = new Map<string, Matrix4>();
    const hidden = new Set<string>();
    for (const node of nodes) {
      const motion = e.clip.members?.[node.id];
      const b = latest(motion?.bindings, age);
      let change = node.parentId ? changes.get(node.parentId) : undefined;
      const original = new Matrix4().fromArray(node.worldMatrix);
      if (motion && (b || motion.keys?.length)) {
        const world = memberAt(e, node, motion, age, original, b);
        if (world) change = world.multiply(original.clone().invert());
        else hidden.add(node.id);
      } else if (node.parentId && hidden.has(node.parentId)) hidden.add(node.id);
      if (hidden.has(node.id)) node.visible = false;
      if (change) {
        changes.set(node.id, change);
        node.independentMotion = true;
        const moved = original.premultiply(change);
        node.worldMatrix = moved.toArray();
        node.worldPosition = plain(position(moved));
        node.modelMatrix = new Matrix4().fromArray(node.modelMatrix).premultiply(change).toArray();
      }
    }
    return nodes;
  }
  function memberAt(e: SpaceEntry, node: EvaluatedNode, motion: MemberMotion, age: number, original: Matrix4, b?: SpaceBinding): Matrix4 | undefined {
    if (!b) return moveMember(motion, age, 0, original.clone());
    const parent = reference(e, b, age);
    if (!parent) return;
    if (!b.keepWorld) {
      const local = nodeMatrix(node);
      return moveMember(motion, age, b.tick, combine(parent, local, b.worldOffset));
    }
    const switched = transitionAge(e, b);
    const start = reference(e, b, switched);
    if (!start) return;
    const snapshotKey = `${e.clip.id}:${switched}`;
    let scene = snapshots.get(snapshotKey);
    if (!scene) {
      const root = rootAt(e, switched);
      if (!root) return;
      scene = new Map(sceneAt(e, switched, root).map(n => [n.id, n]));
      snapshots.set(snapshotKey, scene);
    }
    const snapshot = scene.get(node.id);
    if (!snapshot) return;
    const prior = { ...motion, keys: motion.keys?.filter(k => k.tick < b.tick) };
    const previous = memberAt(e, snapshot, prior, switched, new Matrix4().fromArray(snapshot.worldMatrix), latest(motion.bindings, b.tick - 1));
    if (previous) return moveMember(motion, age, b.tick, parent.clone().multiply(start.invert()).multiply(previous));
  }
  function resolve(e: SpaceEntry, at: number): SpacePose | undefined {
    const key = `${at}:${e.clip.id}`;
    if (cache.has(key)) return cache.get(key);
    if (resolving.has(key)) throw new Error(`空间绑定循环：${[...resolving, key].join(' → ')}`);
    resolving.add(key);
    const age = at - e.start;
    const root = rootAt(e, age);
    let pose: SpacePose | undefined;
    if (root) {
      pose = { matrix: root.toArray(), position: plain(position(root)) };
      if (e.asset.type === 'display') pose.nodes = membersAt(e, age, root);
    }
    resolving.delete(key);
    cache.set(key, pose);
    return pose;
  }
  const result = new Map<string, SpacePose>();
  for (const entry of entries) {
    if (tick < entry.start || tick >= entry.start + entry.life || !enabled(entry)) continue;
    const pose = resolve(entry, tick);
    if (pose) result.set(entry.clip.id, pose);
  }
  return result;
}
