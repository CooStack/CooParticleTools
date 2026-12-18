import { defaultBlockState, resourceLocation, resourcePath, type MinecraftBlockState, type MinecraftSelection, type MinecraftSource } from './resources.ts';

export type DisplayContext = 'gui' | 'ground' | 'fixed' | 'head' | 'firstperson_righthand' | 'firstperson_lefthand' | 'thirdperson_righthand' | 'thirdperson_lefthand';
export type Vec3 = [number, number, number];
export type Direction = 'up' | 'down' | 'north' | 'south' | 'east' | 'west';
export type Face = { texture: string; uv?: [number, number, number, number]; rotation?: number; tintindex?: number };
export type Element = {
  from: Vec3; to: Vec3; shade?: boolean;
  rotation?: { origin: Vec3; axis: 'x' | 'y' | 'z'; angle: number; rescale?: boolean };
  faces: Partial<Record<Direction, Face>>;
};
type ModelChoice = { model: string; weight?: number; x?: number; y?: number; uvlock?: boolean };
type Choices = ModelChoice | ModelChoice[];
type Conditions = Record<string, string | Conditions[]>;
type BlockState = { variants?: Record<string, Choices>; multipart?: { when?: Conditions; apply: Choices }[] };
type ItemTransform = { translation?: Vec3; rotation?: Vec3; scale?: Vec3 };
type Override = { predicate: Record<string, number>; model: string };
type Model = {
  parent?: string; textures?: Record<string, string>; elements?: Element[];
  display?: Partial<Record<DisplayContext, ItemTransform>>; gui_light?: 'front' | 'side';
  overrides?: Override[]; ambientocclusion?: boolean;
};
export type ResolvedModel = Model & { builtin?: 'generated' | 'entity' };
export type MinecraftModelOptions = MinecraftSelection & {
  displayContext?: DisplayContext; itemPredicates?: Record<string, number>; seed?: number; itemTint?: number; glint?: boolean;
};
export type BakedPart = ModelChoice & { data: ResolvedModel };

const modelJSON = new WeakMap<MinecraftSource, Map<string, Promise<unknown>>>();

export function readResourceJSON<T>(source: MinecraftSource, path: string): Promise<T> {
  let cache = modelJSON.get(source);
  if (!cache) modelJSON.set(source, cache = new Map());
  const before = cache.get(path);
  if (before) return before as Promise<T>;
  const load = (async () => {
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await source.read(path))) as T; }
    catch (cause) { throw new Error(`无法解析 Minecraft 资源 ${path}：${cause instanceof Error ? cause.message : String(cause)}`, { cause }); }
  })();
  cache.set(path, load);
  return load;
}

async function resolveModel(source: MinecraftSource, id: string, chain: string[] = []): Promise<ResolvedModel> {
  const normalized = resourceLocation(id).join(':');
  if (normalized === 'minecraft:builtin/generated') return { builtin: 'generated' };
  if (normalized === 'minecraft:builtin/entity') return { builtin: 'entity' };
  if (chain.includes(normalized) || chain.length >= 64) throw new Error(`模型父级循环或嵌套过深：${normalized}`);
  const model = await readResourceJSON<Model>(source, resourcePath(normalized, 'models', 'json'));
  if (!model || typeof model !== 'object' || Array.isArray(model)) throw new Error(`模型格式无效：${normalized}`);
  if (!model.parent) return model;
  const parent = await resolveModel(source, model.parent, [...chain, normalized]);
  return { ...parent, ...model, textures: { ...parent.textures, ...model.textures }, display: { ...parent.display, ...model.display } };
}

export function resolveTexture(model: ResolvedModel, name: string): string {
  const seen = new Set<string>();
  if (model.textures && Object.hasOwn(model.textures, name)) name = `#${name}`;
  while (name.startsWith('#')) {
    const key = name.slice(1);
    if (seen.has(key)) throw new Error(`纹理引用循环：${name}`);
    seen.add(key);
    const value = model.textures?.[key];
    if (!value) throw new Error(`模型缺少纹理引用 ${name}`);
    name = value;
  }
  return name;
}

function matches(state: MinecraftBlockState, name: string, rule: string): boolean {
  const inverse = rule.startsWith('!');
  const options = (inverse ? rule.slice(1) : rule).split('|');
  return options.includes(state[name]) !== inverse;
}

function matchesMultipart(state: MinecraftBlockState, conditions: Conditions): boolean {
  return Object.entries(conditions).every(([key, value]) => {
    if (key === 'OR' || key === 'AND') {
      if (!Array.isArray(value)) throw new Error(`多部件条件 ${key} 无效`);
      const predicate = (term: Conditions) => matchesMultipart(state, term);
      return key === 'OR' ? value.some(predicate) : value.every(predicate);
    }
    if (typeof value !== 'string') throw new Error(`多部件属性 ${key} 无效`);
    return matches(state, key, value);
  });
}

function chooseModel(choices: Choices, seed: number): ModelChoice {
  if (!Array.isArray(choices)) return choices;
  if (!choices.length) throw new Error('方块没有可用模型变体');
  const total = choices.reduce((sum, choice) => sum + (choice.weight ?? 1), 0);
  const first = Math.imul(seed ^ seed >>> 16, 0x85ebca6b);
  const second = Math.imul(first ^ first >>> 13, 0xc2b2ae35);
  let offset = ((second ^ second >>> 16) >>> 0) % total;
  for (const choice of choices) {
    offset -= choice.weight ?? 1;
    if (offset < 0) return choice;
  }
  return choices[0];
}

export function blockModelChoices(definition: BlockState, state: MinecraftBlockState, seed: number): ModelChoice[] {
  if (definition.variants) {
    const chosen = Object.entries(definition.variants).find(([key]) => !key || key.split(',').every(term => {
      const [property, value] = term.split('=');
      return state[property] === value;
    }));
    if (!chosen) throw new Error(`方块状态没有模型：${JSON.stringify(state)}`);
    return [chooseModel(chosen[1], seed)];
  }
  if (definition.multipart) return definition.multipart
    .filter(part => !part.when || matchesMultipart(state, part.when)).map(part => chooseModel(part.apply, seed));
  throw new Error('方块状态缺少 variants 或 multipart');
}

const invisibleBlocks = new Set(['air', 'cave_air', 'void_air', 'barrier', 'structure_void', 'light', 'moving_piston', 'bubble_column']);

export async function loadMinecraftModel(source: MinecraftSource, options: MinecraftModelOptions) {
  const [namespace, id] = resourceLocation(options.id);
  const identifier = `${namespace}:${id}`;
  const resource = source.catalog.resources.find(entry => entry.id === identifier && entry.kind === options.kind);
  if (!resource) throw new Error(`客户端注册表缺少资源 ${identifier}`);
  let state: MinecraftBlockState = {};
  let parts: BakedPart[] = [];
  if (options.kind === 'block') {
    state = { ...defaultBlockState(resource), ...options.state };
    for (const [name, value] of Object.entries(state)) {
      if (!resource.properties?.[name]?.[1].includes(value)) throw new Error(`${identifier} 不支持方块状态 ${name}=${value}`);
    }
    if (!(namespace === 'minecraft' && invisibleBlocks.has(id))) {
      const definition = await readResourceJSON<BlockState>(source, resourcePath(identifier, 'blockstates', 'json'));
      parts = await Promise.all(blockModelChoices(definition, state, options.seed ?? 0)
        .map(async choice => ({ ...choice, data: await resolveModel(source, choice.model) })));
    }
  } else if (identifier !== 'minecraft:air') {
    const modelId = `${namespace}:item/${id}`;
    let data = await resolveModel(source, modelId);
    const overrides = data.overrides ?? [];
    const override = overrides.slice().reverse().find(({ predicate }) => Object.entries(predicate).every(([key, min]) => {
      const value = options.itemPredicates?.[key] ?? options.itemPredicates?.[`minecraft:${key}`];
      return value !== undefined && value >= min;
    }));
    if (override) data = await resolveModel(source, override.model);
    parts = [{ model: override?.model ?? modelId, data }];
  }
  return { parts, state, identifier };
}
