import { shallowRef } from 'vue';
import type { TickAction } from '../../tick-actions.ts';

export type ProjectValue = string | number | boolean;
export type GlobalType = 'Int' | 'Long' | 'Float' | 'Double' | 'Boolean' | 'String' | 'Vec3' | 'RelativeLocation' | 'Vector3f';
export type ScaleType = 'none' | 'linear' | 'bezier';
export type RunMode = 'auto' | 'manual';
export type AlphaType = 'none' | 'alpha';
export type DisplayType = 'rotateToPoint' | 'rotateAsAxis' | 'rotateToWithAngle' | 'expression';
export type AngleMode = 'numeric' | 'expr';
export type AngleUnit = 'deg' | 'rad';

export interface VectorState { x: number; y: number; z: number }
export interface GlobalValue {
  name: string; type: GlobalType; value: string; codec?: boolean; mutable?: boolean;
}
export interface AnimateValue { count: number; condition: string }
export interface ScaleState {
  type: ScaleType; runMode: RunMode; reversedOnDisable: boolean;
  min: number; max: number; tick: number;
  c1x: number; c1y: number; c1z: number; c2x: number; c2y: number; c2z: number;
}
export interface AlphaState {
  type: AlphaType; runMode: RunMode; startMax: boolean; decreaseOnDisable: boolean;
  min: number; max: number; tick: number;
}
export interface DisplayAction {
  type: DisplayType; toExpr: string; toPreset: string; toManualCtor: string;
  toManualX: number; toManualY: number; toManualZ: number;
  angleMode: AngleMode; angleValue: number; angleUnit: AngleUnit;
  angleExpr: string; angleExprPreset: string; expression: string;
}
export interface ProjectModel {
  projectName: string; packageName: string; mapping: 'yarn' | 'mojmap';
  compositionType: 'particle' | 'sequenced'; disabledInterval: number; previewPlayTicks: number;
  enableRemoveStatusOverride: boolean; useCParticle: boolean;
  compositionAxisExpr: string; compositionAxisPreset: string;
  compositionAxisManualCtor: string; compositionAxisManualX: number;
  compositionAxisManualY: number; compositionAxisManualZ: number;
  projectScale: ScaleState; projectAlpha: AlphaState;
  globalVars: GlobalValue[]; globalConsts: GlobalValue[]; compositionAnimates: AnimateValue[];
  displayActions: DisplayAction[]; mappingVec3Type: string; tickActions: TickAction[];
}

export interface ProjectHost {
  state: ProjectModel;
  updateProjectField(field: string, value: ProjectValue): void;
  updateProjectAxis(field: string, value: ProjectValue): void;
  updateProjectScale(field: string, value: ProjectValue): void;
  updateProjectAlpha(field: string, value: ProjectValue): void;
  updateGlobalValue(kind: 'var' | 'const', index: number, field: string, value: ProjectValue): void;
  updateGlobalVector(index: number, axis: 'x' | 'y' | 'z', value: string | number): void;
  updateGlobalColor(index: number, value: string): void;
  updateAnimate(index: number, field: 'count' | 'condition', value: string | number): void;
  updateDisplay(index: number, field: string, value: ProjectValue): void;
  updateTickActions(actions: TickAction[]): void;
  migrateDisplayActions(actions: TickAction[]): void;
  addProjectItem(kind: 'var' | 'const' | 'animate' | 'display'): void;
  removeProjectItem(kind: 'var' | 'const' | 'animate' | 'display', index: number): void;
  applyProjectAxisManual(): void;
  applyDisplayManual(index: number): void;
  openProjectBezier(): void;
  copyProjectBezier(): Promise<void>;
  pasteProjectBezier(): Promise<void>;
  onProjectExpressionInput(index: number, value: string, target: HTMLTextAreaElement): void;
  onProjectExpressionCommit(index: number, value: string, target: HTMLTextAreaElement): void;
  syncProjectInspector(): void;
}

export const projectModel = shallowRef<ProjectModel | null>(null);
export const projectHost = shallowRef<ProjectHost | null>(null);

export function connectCompositionProject(host: ProjectHost): void {
  projectHost.value = host;
  projectModel.value = snapshotProject(host.state);
}

export function publishCompositionProject(host: ProjectHost): void {
  if (projectHost.value === host) projectModel.value = snapshotProject(host.state);
}

export function disconnectCompositionProject(host: ProjectHost): void {
  if (projectHost.value !== host) return;
  projectHost.value = null;
  projectModel.value = null;
}

function snapshotProject(state: ProjectModel): ProjectModel {
  return JSON.parse(JSON.stringify(state)) as ProjectModel;
}
