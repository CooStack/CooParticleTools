import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { progressAt } from '../animation/keyframes.js';
import { createPointsBuilderProject } from '../pointsbuilder/defaults.js';
import { evaluatePointsProject } from '../pointsbuilder/evaluator.js';
import { mulberry32, withPreviewRandom } from '../preview/random-context.js';
import { evaluateGeneratorExpressionDetailed } from '../generator/typed-expression.js';
export { createDisplayProject } from './project.ts';

export type Vec3 = { x: number; y: number; z: number };
export type NodeKind = 'group' | 'item' | 'block' | 'anchor';
export type Facing = 'fixed' | 'inherit' | 'movement' | 'lookAt' | 'billboard';
export interface Properties {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  pivot: Vec3;
  modelRotation: Vec3;
  visible: boolean;
  resource: string;
  state: Record<string, string>;
}
export type Property = keyof Properties;
export type StaggerOrder = 'together' | 'forward' | 'reverse' | 'centerOut' | 'outsideIn' | 'near' | 'far' | 'random';
export interface Stagger {
  order: StaggerOrder;
  mode: 'interval' | 'total';
  interval: number;
  total: number;
  center: Vec3;
  seed: number;
  indices?: number[];
  phase?: boolean;
}
export interface DisplayArray {
  builder: ReturnType<typeof createPointsBuilderProject>;
  overrides: Record<number, Partial<Properties>>;
  excluded: number[];
  stagger: Stagger;
}
export interface DisplayNode extends Properties {
  id: string;
  parentId: string | null;
  kind: NodeKind;
  name: string;
  facing: Facing;
  itemContext?: string;
  glint?: boolean;
  targetId?: string;
  array?: DisplayArray;
}
export interface DisplayKey {
  tick: number;
  value: Properties[Property];
  interpolation: 'hold' | 'linear' | 'bezier';
  handles?: number[];
}
export interface DisplayTrack {
  nodeId: string;
  property: Property;
  keys: DisplayKey[];
  shortest?: boolean;
  expressions?: Partial<Record<keyof Vec3, string>>;
}
export interface DisplayAction {
  id: string;
  name: string;
  duration: number;
  loop: boolean;
  tracks: DisplayTrack[];
}
export interface DisplayProject {
  tool: 'display';
  schemaVersion: 1;
  projectName: string;
  packageName: string;
  mapping: string;
  nodes: DisplayNode[];
  actions: DisplayAction[];
  variables: Record<string, number>;
}
export interface EvaluatedNode extends DisplayNode {
  sourceId: string;
  index: number | null;
  worldPosition: Vec3;
  worldMatrix: number[];
  modelMatrix: number[];
}
export interface SceneOptions {
  camera?: Vec3;
  rootMatrix?: number[];
  variables?: Record<string, number>;
  overrides?: Record<string, Partial<Properties>>;
}

const zero = (): Vec3 => ({ x: 0, y: 0, z: 0 });
export function createNode(kind: NodeKind, name: string = kind, parentId: string | null = null): DisplayNode {
  return {
    id: crypto.randomUUID(), name, parentId, kind, position: zero(), rotation: zero(),
    pivot: zero(), modelRotation: zero(), scale: { x: 1, y: 1, z: 1 }, visible: true,
    resource: kind === 'block' ? 'minecraft:stone' : kind === 'item' ? 'minecraft:diamond_sword' : '',
    state: {}, facing: 'inherit'
  };
}
export function createAction(name = 'idle', duration = 20): DisplayAction {
  return { id: crypto.randomUUID(), name, duration, loop: false, tracks: [] };
}
export function createArray(builder = createPointsBuilderProject()): DisplayArray {
  return {
    builder, overrides: {}, excluded: [],
    stagger: { order: 'together', mode: 'interval', interval: 2, total: 60, center: zero(), seed: 1 }
  };
}

export function arrayPoints(array: DisplayArray): Vec3[] {
  return withPreviewRandom(1, () => evaluatePointsProject(array.builder));
}

const vector = ({ x, y, z }: Vec3) => new Vector3(x, y, z);
const plain = ({ x, y, z }: Vec3): Vec3 => ({ x, y, z });
const rad = Math.PI / 180;
const quaternion = ({ x, y, z }: Vec3) => new Quaternion().setFromEuler(new Euler(x * rad, y * rad, z * rad));

export function staggerOffsets(points: Vec3[], stagger: Stagger, duration: number): number[] {
  const offsets = points.map(() => 0);
  if (stagger.order === 'together') return offsets;
  const selected = stagger.indices && new Set(stagger.indices);
  const indices = points.map((_, i) => i).filter(i => !selected || selected.has(i));
  if (!indices.length) return offsets;
  if (stagger.mode === 'total' && stagger.total < duration) throw new RangeError('总时长不足以播放一次动作');
  if (indices.length === 1) return offsets;
  const random = mulberry32(stagger.seed);
  const center = vector(stagger.center);
  const priorities = points.map((point, i) => {
    const distance = Math.abs(i - (points.length - 1) / 2);
    switch (stagger.order) {
      case 'centerOut': return distance;
      case 'outsideIn': return -distance;
      case 'near': return vector(point).distanceToSquared(center);
      case 'far': return -vector(point).distanceToSquared(center);
      case 'reverse': return -i;
      case 'random': return random();
      default: return i;
    }
  });
  indices.sort((a, b) => priorities[a] - priorities[b]);
  const interval = stagger.mode === 'total' ? (stagger.total - duration) / (indices.length - 1) : stagger.interval;
  indices.forEach((i, rank) => { offsets[i] = rank * interval; });
  return offsets;
}

function findNode(project: DisplayProject, id: string) {
  const node = project.nodes.find(node => node.id === id);
  if (!node) throw new Error(`展示节点不存在：${id}`);
  return node;
}

export function reparentNode(project: DisplayProject, id: string, parentId: string | null) {
  const node = findNode(project, id);
  for (let parent = parentId; parent; parent = findNode(project, parent).parentId) {
    if (parent === id) throw new Error('不能把节点放入自己的子树');
  }
  node.parentId = parentId;
}

function copyData<T>(value: T): T {
  // 工程也可能由 Vue 代理，直接 structuredClone 不能复制代理对象。
  return JSON.parse(JSON.stringify(value));
}

export function copySubtree(project: DisplayProject, id: string): DisplayNode {
  const originals = [findNode(project, id)];
  for (const parent of originals) originals.push(...project.nodes.filter(n => n.parentId === parent.id));
  const ids = new Map(originals.map(n => [n.id, crypto.randomUUID()]));
  const remap = (id: string) => {
    const source = id.split('#')[0];
    return (ids.get(source) ?? source) + id.slice(source.length);
  };
  const copies = copyData(originals);
  for (const node of copies) {
    node.id = remap(node.id);
    if (node.parentId) node.parentId = remap(node.parentId);
    if (node.targetId) node.targetId = remap(node.targetId);
  }
  for (const action of project.actions) {
    const tracks = action.tracks.filter(t => ids.has(t.nodeId.split('#')[0]));
    action.tracks.push(...copyData(tracks).map(t => ({ ...t, nodeId: remap(t.nodeId) })));
  }
  copies[0].name += ' 副本';
  project.nodes.push(...copies);
  return copies[0];
}

export function detachMember(project: DisplayProject, id: string, index: number) {
  const node = findNode(project, id);
  const array = node.array;
  const point = array && arrayPoints(array)[index];
  if (!point || !array || array.excluded.includes(index)) throw new Error('排列成员不存在');
  const previousCount = project.nodes.length;
  const copy = copySubtree(project, id);
  const copiedIds = new Set(project.nodes.slice(previousCount).map(n => n.id));
  let depth = 0;
  for (let parentId = node.parentId; parentId;) {
    const parent = findNode(project, parentId);
    if (parent.array) depth++;
    parentId = parent.parentId;
  }
  delete copy.array;
  Object.assign(copy, copyData(array.overrides[index] ?? {}));
  copy.name = `${node.name} · ${index + 1}`;
  copy.position = plain(vector(copy.position).add(point));
  for (const action of project.actions) {
    // 只折叠本层的生成序号，保留成员内部的子排列和挂点轨道。
    const tracks = new Map<string, DisplayTrack>();
    action.tracks = action.tracks.filter(track => {
      const [source, ...path] = track.nodeId.split('#');
      if (!copiedIds.has(source)) return true;
      if (path.length > depth) {
        if (Number(path[depth]) !== index) return false;
        path.splice(depth, 1);
        track.nodeId = [source, ...path].join('#');
        tracks.set(`${track.nodeId}:${track.property}`, track);
      }
      return true;
    }).filter(track => {
      const override = tracks.get(`${track.nodeId}:${track.property}`);
      return !override || override === track;
    });
    for (const track of action.tracks) {
      if (track.nodeId.split('#')[0] === copy.id && track.property === 'position') {
        for (const key of track.keys) key.value = plain(vector(key.value as Vec3).add(point));
        for (const axis of axes) {
          const expression = track.expressions?.[axis];
          if (track.expressions && expression && point[axis]) track.expressions[axis] = `(${expression}) + (${point[axis]})`;
        }
      }
    }
  }
  delete array.overrides[index];
  array.excluded.push(index);
  return copy;
}

const axes = ['x', 'y', 'z'] as const;
const vectorFields = ['position', 'rotation', 'pivot', 'modelRotation', 'scale'] as const;
function isVector(value: unknown): value is Vec3 {
  return !!value && typeof value === 'object' && axes.every(axis => Number.isFinite(Reflect.get(value, axis)));
}

function trackValue(track: DisplayTrack, initial: DisplayKey['value'], tick: number) {
  let left: DisplayKey | undefined;
  let right: DisplayKey | undefined;
  for (const key of track.keys) {
    if (key.tick <= tick) {
      if (!left || left.tick <= key.tick) left = key;
    } else if (!right || key.tick < right.tick) right = key;
  }
  if (!left) return initial;
  if (!right || right.interpolation === 'hold' || !isVector(left.value) || !isVector(right.value)) return left.value;
  const t = progressAt(right, (tick - left.tick) / (right.tick - left.tick));
  if (track.property === 'rotation' && track.shortest) {
    const rotation = quaternion(left.value).slerp(quaternion(right.value), t);
    const { x, y, z } = new Euler().setFromQuaternion(rotation);
    return { x: x / rad, y: y / rad, z: z / rad };
  }
  return plain(vector(left.value).lerp(right.value, t));
}

function applyTracks(node: DisplayNode, tracks: DisplayTrack[], tick: number, scope: Record<string, number>) {
  for (const track of tracks) {
    let value = trackValue(track, node[track.property], tick);
    if (track.expressions && isVector(value)) {
      value = { ...value };
      for (const axis of axes) {
        const source = track.expressions[axis];
        if (!source) continue;
        const result = evaluateGeneratorExpressionDetailed(source, scope, scope);
        if (!result.valid || !Number.isFinite(result.value)) {
          throw new Error(`${node.name}.${track.property}.${axis}：${result.message || '表达式需要返回有效数值'}`);
        }
        value[axis] = result.value;
      }
    }
    Object.assign(node, { [track.property]: value });
  }
}

export function localMatrix(node: Pick<Properties, 'position' | 'rotation' | 'scale' | 'pivot'>, rotation = quaternion(node.rotation)) {
  const pivot = vector(node.pivot);
  return new Matrix4().compose(vector(node.position).add(pivot), rotation, vector(node.scale))
    .multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
}

interface Member {
  source: DisplayNode;
  id: string;
  parentId: string | null;
  index: number | null;
  suffix: string;
  point: Vec3;
  offset: number;
  count: number;
  phase: boolean;
}

function expandMembers(project: DisplayProject, duration: number) {
  const children = new Map<string | null, DisplayNode[]>();
  for (const node of project.nodes) {
    const list = children.get(node.parentId) ?? [];
    list.push(node);
    children.set(node.parentId, list);
  }
  const members = new Map<string, Member>();
  function visit(parent?: Member) {
    for (const node of children.get(parent?.source.id ?? null) ?? []) {
      const array = node.array;
      const points = array ? arrayPoints(array) : [zero()];
      const excluded = new Set(array?.excluded);
      const stagger = array?.stagger;
      const offsets = stagger ? staggerOffsets(points, {
        ...stagger, indices: (stagger.indices ?? points.map((_, i) => i)).filter(i => !excluded.has(i))
      }, duration) : [0];
      points.forEach((point, i) => {
        if (excluded.has(i)) return;
        const suffix = (parent?.suffix ?? '') + (array ? `#${i}` : '');
        const member = {
          source: node, id: node.id + suffix, parentId: parent?.id ?? null, suffix, point,
          index: array ? i : parent?.index ?? null, count: array ? points.length : parent?.count ?? 1,
          offset: offsets[i] + (parent?.offset ?? 0), phase: stagger?.phase ?? parent?.phase ?? false
        };
        members.set(member.id, member);
        visit(member);
      });
    }
  }
  visit();
  return members;
}

export function evaluateScene(project: DisplayProject, tick: number, actionId?: string | null, options: SceneOptions = {}): EvaluatedNode[] {
  const action = actionId ? project.actions.find(a => a.id === actionId) : undefined;
  if (actionId && !action) throw new Error(`动作不存在：${actionId}`);
  const duration = action?.duration ?? 0;
  const members = expandMembers(project, duration);
  const tracks = new Map<string, DisplayTrack[]>();
  for (const track of action?.tracks ?? []) {
    const list = tracks.get(track.nodeId) ?? [];
    list.push(track);
    tracks.set(track.nodeId, list);
  }
  const root = options.rootMatrix ? new Matrix4().fromArray(options.rootMatrix) : new Matrix4();
  const variables = { ...project.variables, ...options.variables };
  function sample(member: Member, time: number) {
    const { source, id, index, offset, count, point, parentId } = member;
    const node = { ...source, id, parentId };
    const elapsed = time - offset;
    if (source.array && index !== null) Object.assign(node, source.array.overrides[index]);
    if (action && (elapsed >= 0 || (action.loop && member.phase))) {
      const age = action.loop ? ((elapsed % duration) + duration) % duration : Math.min(duration, elapsed);
      const scope = { ...variables, age, tick: age, progress: age / duration, index: index ?? 0, count };
      applyTracks(node, tracks.get(source.id) ?? [], age, scope);
      if (id !== source.id) applyTracks(node, tracks.get(id) ?? [], age, scope);
    }
    Object.assign(node, options.overrides?.[source.id], options.overrides?.[id]);
    node.position = plain(vector(node.position).add(point));
    return node;
  }

  const results = new Map<string, EvaluatedNode>();
  const visiting = new Set<string>();
  function evaluate(id: string): EvaluatedNode {
    const cached = results.get(id);
    if (cached) return cached;
    if (visiting.has(id)) throw new Error(`朝向依赖循环：${[...visiting, id].join(' → ')}`);
    visiting.add(id);
    const member = members.get(id);
    if (!member) throw new Error(`找不到朝向目标：${id}`);
    const node = sample(member, tick);
    const parent = node.parentId ? evaluate(node.parentId) : undefined;
    const basis = parent ? new Matrix4().fromArray(parent.worldMatrix) : root;
    const rotation = quaternion(node.rotation);
    let direction: Vector3 | undefined;
    if (node.facing === 'billboard' || node.facing === 'lookAt') {
      const target = node.targetId;
      const sibling = target && members.has(target + member.suffix) ? target + member.suffix : target;
      const position = node.facing === 'billboard' ? options.camera : sibling && evaluate(sibling).worldPosition;
      if (position) direction = vector(position).applyMatrix4(basis.clone().invert()).sub(node.position).sub(node.pivot);
    } else if (node.facing === 'movement' && action) {
      const current = vector(node.position);
      const end = action.loop ? tick : Math.min(tick, member.offset + duration);
      const start = Math.max(member.phase ? 0 : member.offset, end - duration);
      for (let time = end; time > start; time--) {
        direction = current.clone().sub(sample(member, Math.max(start, time - 1)).position);
        if (direction.lengthSq() > 1e-16) break;
      }
    } else if (node.facing === 'fixed') {
      rotation.premultiply(new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(basis)).invert());
    }
    if (direction && direction.lengthSq() > 1e-16) {
      rotation.premultiply(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), direction.normalize()));
    }
    const world = basis.clone().multiply(localMatrix(node, rotation));
    const model = world.clone().multiply(new Matrix4().makeRotationFromQuaternion(quaternion(node.modelRotation)));
    const value = {
      ...node, sourceId: member.source.id, index: member.index, visible: node.visible && (parent?.visible ?? true),
      worldPosition: plain(new Vector3().setFromMatrixPosition(world)), worldMatrix: world.toArray(), modelMatrix: model.toArray()
    };
    results.set(id, value);
    visiting.delete(id);
    return value;
  }
  return Array.from(members.keys(), evaluate);
}

export function actionDuration(project: DisplayProject, action: DisplayAction) {
  let end = action.duration;
  for (const member of expandMembers(project, action.duration).values()) {
    end = Math.max(end, member.offset + action.duration);
  }
  return end;
}

export function removeNode(project: DisplayProject, id: string) {
  const removed = new Set([id]);
  for (const parent of removed) {
    for (const child of project.nodes) if (child.parentId === parent) removed.add(child.id);
  }
  const dependent = project.nodes.find(n => !removed.has(n.id) && n.targetId && removed.has(n.targetId.split('#')[0]));
  if (dependent) throw new Error(`请先解除 ${dependent.name} 的目标引用`);
  project.nodes = project.nodes.filter(n => !removed.has(n.id));
  for (const action of project.actions) {
    action.tracks = action.tracks.filter(track => !removed.has(track.nodeId.split('#')[0]));
  }
}

function validateProperty(key: string, value: unknown) {
  const valid = key === 'visible' ? typeof value === 'boolean'
    : key === 'resource' ? typeof value === 'string'
    : key === 'state' ? value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(v => typeof v === 'string')
    : vectorFields.some(field => field === key) && isVector(value);
  if (!valid) throw new Error(`无效的展示属性：${key}`);
}

export function normalizeDisplayProject(input: unknown): DisplayProject {
  if (!input || typeof input !== 'object' || !('tool' in input) || input.tool !== 'display') throw new Error('需要 DisplayEntity 工程');
  const project = copyData(input) as DisplayProject;
  if (project.schemaVersion !== 1) throw new Error(`不支持的展示工程版本：${project.schemaVersion}`);
  if (!Array.isArray(project.nodes) || !Array.isArray(project.actions) || typeof project.projectName !== 'string') {
    throw new Error('展示工程缺少名称、场景或动作列表');
  }
  project.variables ??= {};
  project.packageName ??= '';
  project.mapping ??= 'mojmap';
  if (!Object.values(project.variables).every(Number.isFinite)) throw new Error('展示变量必须为有限数值');
  const ids = new Set<string>();
  for (const node of project.nodes) {
    if (!node.id || node.id.includes('#') || ids.has(node.id)) throw new Error(`无效或重复的节点标识：${node.id}`);
    ids.add(node.id);
    if (!['item', 'group', 'block', 'anchor'].includes(node.kind)) throw new Error(`未知节点类型：${node.kind}`);
    for (const key of [...vectorFields, 'visible', 'state', 'resource'] as const) validateProperty(key, node[key]);
    if (node.array) {
      const { builder, stagger, overrides, excluded } = node.array;
      if (!builder || !Array.isArray(excluded) || !isVector(stagger.center) || !Number.isFinite(stagger.interval) || stagger.interval < 0 || !Number.isFinite(stagger.total)) {
        throw new Error(`${node.name} 排列参数无效`);
      }
      for (const patch of Object.values(overrides)) {
        for (const [key, value] of Object.entries(patch)) validateProperty(key, value);
      }
    }
  }
  const parents = new Map(project.nodes.map(n => [n.id, n.parentId]));
  const checked = new Set<string>();
  for (const node of project.nodes) {
    const path = new Set<string>();
    let id: string | null = node.id;
    while (id !== null && !checked.has(id)) {
      if (!parents.has(id)) throw new Error(`父节点不存在：${id}`);
      if (path.has(id)) throw new Error(`父子关系循环：${id}`);
      path.add(id);
      id = parents.get(id)!;
    }
    for (const seen of path) checked.add(seen);
  }
  const actions = new Set<string>();
  for (const action of project.actions) {
    if (!action.id || actions.has(action.id) || !Number.isFinite(action.duration) || action.duration <= 0) throw new Error(`动作标识或时长无效：${action.name}`);
    actions.add(action.id);
    for (const track of action.tracks) {
      if (!ids.has(track.nodeId.split('#')[0])) throw new Error(`动作引用不存在的节点：${track.nodeId}`);
      for (const key of track.keys) {
        if (!Number.isFinite(key.tick) || key.tick < 0) throw new Error('无效的关键帧时间');
        validateProperty(track.property, key.value);
      }
    }
  }
  return project;
}
