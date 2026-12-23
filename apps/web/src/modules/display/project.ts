import type { createPointsBuilderProject } from '../pointsbuilder/defaults.js';
import type { ExternalItem } from '../minecraft/external-item.ts';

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
  externalItems?: Record<string, ExternalItem>;
}

export function createDisplayProject(projectName = 'Display', packageName = '', mapping = 'mojmap'): DisplayProject {
  return { tool: 'display', schemaVersion: 1, projectName, packageName, mapping, nodes: [], actions: [], variables: {} };
}

export function createNode(kind: NodeKind, name: string = kind, parentId: string | null = null): DisplayNode {
  const zero = (): Vec3 => ({ x: 0, y: 0, z: 0 });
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
