<script setup lang="ts">
import { ref, computed, nextTick, onBeforeUnmount, shallowRef, watch, watchEffect } from 'vue';
import type { DockviewApi, Direction } from 'dockview-core';
import { DockingWorkspace } from '../../modules/workspace/docking-workspace';
import { formatGeneratorVectorValue, parseGeneratorVectorValue } from '../../modules/generator/parameter-values';
import { actionDuration, arrayPoints, createAction, createArray, createNode, detachMember,
  evaluateScene, type DisplayProject, type DisplayTrack, type NodeKind,
  type Property, type Properties, type Vec3, type EvaluatedNode } from '../../modules/display/scene';
import { buildDisplayTree, canEditDisplayMember, displayAffectedCount, displayKinds as kinds, displaySourceId,
  duplicateDisplayNodes, enterDisplayFormation, groupDisplayNodes, isDisplayMember, memberNumber, moveDisplayNodes, removeDisplayNodes,
  selectedDisplayRoots, type DisplayPlacement } from '../../modules/display/tree';
import { mountViewport } from '../../modules/display/viewport';
import { snapHint, type TransformMode } from '../../modules/display/transform-snap';
import MinecraftResourceBrowser from '../../modules/minecraft/MinecraftResourceBrowser.vue';
import { getMinecraftSource, minecraftResourceDragType, minecraftSourceChanged, resourceLocation,
  type MinecraftSelection, type MinecraftResource } from '../../modules/minecraft/resources';
import CustomSelect from '../CustomSelect.vue';
import NumericInput from '../NumericInput.vue';
import VectorInput from '../VectorInput.vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import SharedIcon from '../SharedIcon.vue';
import DisplayArrayEditor from './DisplayArrayEditor.vue';
import DisplayExternalItems from './DisplayExternalItems.vue';
import DisplayFormationControl from './DisplayFormationControl.vue';
import DisplayPointsEditor from './DisplayPointsEditor.vue';
import { arrayReferences, validatedArrayPoints, type ArrayBuilder } from '../../modules/display/array-edit';
import DisplaySceneTree from './DisplaySceneTree.vue';
import DisplayTimeline from './DisplayTimeline.vue';
import { useDisplayProject } from './useDisplayProject';
import './display.css';

const pointsEditor = ref<InstanceType<typeof DisplayPointsEditor>>();
const pointsTarget = shallowRef<{ id: string; name: string; original: ArrayBuilder; imported?: ArrayBuilder }>();
const pointsFeedback = ref('');
const { project, root, ready, error, notice, dragging, command, cancel, step, undoable, redoable, draftProjectId, save } = useDisplayProject({
  active: () => !!pointsTarget.value,
  flush: () => pointsEditor.value?.flushDraft() ?? Promise.resolve(true)
});
const labels = { position: '位置', rotation: '旋转', scale: '缩放', pivot: '轴心', modelRotation: '模型修正', resource: '资源', visible: '可见', state: '方块状态' };
const modes = ['position', 'rotation', 'scale', 'pivot'] as const;
const modeIcons = { position: 'move', rotation: 'rotate-cw', scale: 'coo-scale', pivot: 'circle-dot' };
const modeShortcuts = { position: ' (W)', rotation: ' (E)', scale: ' (R)', pivot: '' };
const vectors = [...modes, 'modelRotation'] as const;
const facing = { inherit: '继承父级', fixed: '固定', movement: '沿运动方向', lookAt: '看向目标', billboard: '面向相机' };
const contexts = ['FIXED','GROUND','GUI','HEAD','FIRST_PERSON_RIGHT_HAND','FIRST_PERSON_LEFT_HAND','THIRD_PERSON_RIGHT_HAND','THIRD_PERSON_LEFT_HAND'];
const host = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
const layoutButton = ref<HTMLButtonElement>();
const camera = ref<Vec3>();
const renderError = ref('');
const selection = ref<string[]>([]);
const activeId = computed(() => selection.value.at(-1) || '');
const sourceId = computed(() => displaySourceId(activeId.value));
const node = computed(() => project.value.nodes.find(n => n.id === sourceId.value));
const isMember = computed(() => isDisplayMember(activeId.value));
const mode = ref<TransformMode>('position');
const local = ref(true);
const actionId = ref('');
const action = computed(() => project.value.actions.find(a => a.id === actionId.value));
const tick = ref(0);
const playing = ref(false);
const autoKey = ref(true);
const variable = ref('');
const expressionProperty = ref<typeof vectors[number]>('position');
const references = computed(() => node.value?.array ? arrayReferences(project.value, node.value) : { tracks: [], targets: [] });
const drawable = computed(() => node.value?.kind === 'item' || node.value?.kind === 'block');
const editableVectors = computed(() => drawable.value ? vectors : modes);
const discreteKeys = computed<Property[]>(() => {
  if (node.value?.kind === 'block') return ['visible', 'resource', 'state'];
  return drawable.value ? ['visible', 'resource'] : ['visible'];
});
const timelineProperties = computed(() => [...editableVectors.value, ...discreteKeys.value]);
watch(drawable, enabled => {
  if (!enabled && expressionProperty.value === 'modelRotation') expressionProperty.value = 'position';
});
const axes = ['x', 'y', 'z'] as const;
const members = computed(() => node.value ? selection.value
  .filter(id => displaySourceId(id) === sourceId.value && canEditDisplayMember(node.value!, id))
  .map(id => Number(id.split('#')[1])) : []);
const member = computed(() => isMember.value ? members.value.at(-1) ?? null : null);
const override = computed(() => member.value === null ? undefined : node.value?.array?.overrides[member.value]);
const frame = computed(() => {
  try {
    const end = action.value ? actionDuration(project.value, action.value) : 0;
    const args = [tick.value, action.value?.id, { camera: camera.value }] as const;
    return { nodes: evaluateScene(project.value, ...args), end, message: '' };
  } catch (reason) {
    return { nodes: [], end: action.value?.duration || 0, message: String(reason) };
  }
});
const current = computed(() => {
  const instance = frame.value.nodes.find(node => node.id === activeId.value);
  if (instance || !node.value || isMember.value) return { instance, message: '' };
  try {
    const base = { ...project.value, nodes: project.value.nodes.map(node => ({ ...node, array: undefined })) };
    return { instance: evaluateScene(base, tick.value, action.value?.id, { camera: camera.value })
      .find(node => node.id === sourceId.value), message: '' };
  } catch (reason) {
    // A shared node may still have a valid concrete-member aiming target in the real scene.
    return frame.value.message ? { instance: undefined, message: String(reason) } : { instance: undefined, message: '' };
  }
});
const problem = computed(() => error.value || frame.value.message || current.value.message || renderError.value);
const layout = computed(() => {
  try { return { nodes: evaluateScene(project.value, 0), available: true }; }
  catch { return { nodes: [], available: false }; }
});
const tree = computed(() => buildDisplayTree(project.value.nodes, layout.value.nodes));
const visibleObjects = computed(() => frame.value.nodes.filter(node => node.visible && (node.kind === 'item' || node.kind === 'block')).length);
const readOnlyMember = computed(() => !action.value && selection.value.some(id => {
  if (!isDisplayMember(id)) return false;
  const row = tree.value.rows.get(id);
  return !row || !canEditDisplayMember(row.node, id);
}));
const resourceParent = computed(() => selection.value.length === 0 ? null
  : selection.value.length === 1 && !isMember.value ? sourceId.value : undefined);
watch(tree, (next, previous) => {
  const valid = selection.value.filter(id => next.rows.has(id) || (!layout.value.available && next.rows.has(displaySourceId(id))));
  if (valid.length === selection.value.length) return;
  if (valid.length) {
    selection.value = valid;
    return;
  }
  let id = activeId.value;
  while (id && !next.rows.has(id)) id = previous.rows.get(id)?.parent ?? '';
  pick(id);
});
function withoutPoint(n: EvaluatedNode) {
  if (!n.array || n.index === null) return n;
  const point = arrayPoints(n.array)[n.index];
  const position = { ...n.position };
  for (const axis of axes) position[axis] -= point[axis];
  return { ...n, position };
}
const shown = computed(() => current.value.instance ? withoutPoint(current.value.instance) : node.value);
const catalog = shallowRef<MinecraftResource[]>([]);
const block = computed(() => catalog.value.find(r => r.kind === 'block' && r.id === shown.value?.resource));
async function readResources() {
  if (!root) return;
  try { catalog.value = (await getMinecraftSource(root)).catalog.resources; }
  catch (reason) { error.value = String(reason); }
}
void readResources();
window.addEventListener(minecraftSourceChanged, readResources);
onBeforeUnmount(() => window.removeEventListener(minecraftSourceChanged, readResources));
const selectedItems = computed(() => selection.value.flatMap(id => {
  if (id === activeId.value && shown.value) return [shown.value];
  const current = frame.value.nodes.find(n => n.id === id);
  if (current) return [withoutPoint(current)];
  const base = project.value.nodes.find(n => n.id === id);
  return base ? [base] : [];
}));
function mixedValue(key: typeof vectors[number], axis: keyof Vec3) {
  const first = selectedItems.value[0][key][axis];
  return selectedItems.value.every(n => n[key][axis] === first) ? first : '';
}
function batchAxis(key: typeof vectors[number], axis: keyof Vec3, value: string | number) {
  if (value === '') return;
  const targets = selectedItems.value;
  for (const n of targets) edit(key, { ...n[key], [axis]: Number(value) }, false, [n.id]);
}
function replaceResource(resource: MinecraftSelection) {
  if (node.value?.kind !== resource.kind) return;
  edit('resource', resource.id);
  if (resource.kind === 'block') edit('state', resource.state ?? {});
}
const replacing = ref(false);
const replaceItem = computed(() => replacing.value && node.value?.kind === 'item');
const externalDisabled = computed(() => replaceItem.value
  ? readOnlyMember.value || selectedItems.value.some(item => item.kind !== 'item')
  : (replacing.value && node.value?.kind === 'block') || resourceParent.value === undefined);
function changeId(id: string) {
  guard(() => {
    const resource = resourceLocation(id).join(':');
    if (node.value?.kind === 'block' || node.value?.kind === 'item') replaceResource({ kind: node.value.kind, id: resource });
  });
}
function pick(id: string, append = false) {
  if (!id) selection.value = [];
  else if (!append) selection.value = [id];
  else if (selection.value.includes(id)) selection.value = selection.value.filter(v => v !== id);
  else selection.value.push(id);
}
function pickMember(index: number | null, append: boolean) {
  if (index === null) return pick(sourceId.value);
  const prefix = member.value === null ? '' : activeId.value.split('#').slice(0, -1).join('#');
  const candidate = frame.value.nodes.find(n => n.sourceId === sourceId.value && n.index === index && (!prefix || n.id === `${prefix}#${index}`));
  if (candidate) pick(candidate.id, append && member.value !== null);
}
function guard(fn: () => void) {
  error.value = '';
  try { fn(); } catch (reason) { error.value = String(reason); }
}
function add(kind: NodeKind, parent: string | null, resource?: MinecraftSelection, position?: Vec3) {
  if (parent && !project.value.nodes.some(node => node.id === parent)) throw new Error('添加目标已不存在，请重新选择父级');
  const item = createNode(kind, resource?.id.split(':').at(-1) || `${kinds[kind]} ${project.value.nodes.length + 1}`, parent);
  if (resource) {
    item.resource = resource.id;
    item.state = resource.state ?? {};
    const external = project.value.externalItems?.[resource.id];
    if (external) item.name = external.name.split('/').at(-1)!;
  }
  if (position) item.position = position;
  project.value.nodes.push(item);
  pick(item.id);
}
function selectResource(resource: MinecraftSelection) {
  guard(() => {
    if (replacing.value && node.value?.kind === resource.kind) {
      replaceResource(resource);
      return;
    }
    if (resourceParent.value === undefined) throw new Error('请选择一个共享节点或场景根，再添加资源');
    add(resource.kind, resourceParent.value, resource);
  });
}
function drop(e: DragEvent) {
  const data = e.dataTransfer?.getData(minecraftResourceDragType);
  if (!data) return;
  guard(() => {
    const resource = JSON.parse(data);
    if (!['block','item'].includes(resource.kind) || typeof resource.id !== 'string') throw new Error('无效的资源');
    if (resource.id.startsWith('cpd_external:') && !project.value.externalItems?.[resource.id]) throw new Error('请先在当前工程导入这个外部物品');
    add(resource.kind, null, resource, view?.ground(e));
  });
}
function enableArray() {
  const array = createArray();
  const circle: { params: { count: number } } = array.builder.state.root.children[0];
  circle.params.count = 24;
  node.value!.array = array;
  view?.focus(frame.value.nodes);
}
let returnFocus: HTMLElement | undefined;
function restoreFocus(trigger: HTMLElement | undefined, fallback: () => HTMLElement | undefined) {
  if (trigger?.isConnected && !trigger.closest('[inert]')) {
    trigger.focus({ preventScroll: true });
    if (trigger.ownerDocument.activeElement === trigger) return;
  }
  fallback()?.focus({ preventScroll: true });
}
function openPoints(imported?: ArrayBuilder) {
  const selected = node.value;
  if (!selected?.array || pointsTarget.value) return;
  error.value = '';
  pointsFeedback.value = '';
  cancelAnimationFrame(clock);
  playing.value = false;
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  pointsTarget.value = { id: selected.id, name: selected.name, original: selected.array.builder, imported };
}
async function closePoints() {
  pointsTarget.value = undefined;
  await nextTick();
  restoreFocus(returnFocus, () => canvas.value);
  returnFocus = undefined;
}
async function commitPoints(builder: ArrayBuilder) {
  const { id, original } = pointsTarget.value!;
  const selected = project.value.nodes.find(n => n.id === id);
  if (!selected?.array || selected.array.builder !== original) throw new Error('原排列已变化，草稿未交回；可导出 JSON 另存。');
  const current = selected.array;
  const before = arrayPoints(current);
  const after = validatedArrayPoints(builder);
  const count = after.length;
  const geometryChanged = before.length !== count || before.some((p, i) => p.x !== after[i].x || p.y !== after[i].y || p.z !== after[i].z);
  const { tracks, targets } = arrayReferences(project.value, selected);
  const referenced = new Set([...Object.keys(current.overrides).map(Number), ...tracks, ...targets, ...current.stagger.indices ?? [], ...current.excluded]);
  const invalid = [...referenced].filter(index => index >= count).length;
  const next = { ...project.value, nodes: project.value.nodes.map(n => n.id === id ? { ...n, array: { ...current, builder } } : n) };
  if (!await save(next)) throw new Error(error.value || 'Display 保存失败，可以重试');
  project.value = next;
  error.value = '';
  if (geometryChanged) {
    const change = before.length === count ? `排列仍有 ${count} 个点，位置或生成顺序已变化。` : `排列点数 ${before.length} → ${count}。`;
    pointsFeedback.value = `${change}${referenced.size ? '原配置仍按序号关联。' : ''}${invalid ? ` ${invalid} 个已配置序号越界，原配置已保留。` : ''}`;
  }
  const previous = selection.value;
  const remaining = previous.filter(key => {
    const [source, ...path] = key.split('#');
    return source !== id || !path.length || Number(path.at(-1)) < count;
  });
  if (remaining.length !== previous.length) selection.value = remaining.length ? remaining : [id];
}
function mutateTree(operation: (draft: DisplayProject) => void) {
  guard(() => {
    const { externalItems, ...scene } = project.value;
    const before = JSON.stringify(scene);
    const draft: DisplayProject = JSON.parse(before);
    operation(draft);
    if (JSON.stringify(draft) !== before) {
      if (externalItems) draft.externalItems = externalItems;
      project.value = draft;
    }
  });
}
function moveTree(ids: string[], placement: DisplayPlacement) {
  mutateTree(draft => moveDisplayNodes(draft, ids, placement));
}
function enterFormation(id: string) {
  mutateTree(draft => pick(enterDisplayFormation(draft, id)));
}
function renameTree(id: string, name: string) {
  const target = project.value.nodes.find(node => node.id === id);
  if (target && name.trim()) target.name = name.trim();
}

interface DisplayConfirmation {
  title: string;
  detail: string;
  label: string;
  danger?: boolean;
  apply: () => void;
  fallback: () => HTMLElement | undefined;
}
const confirmation = shallowRef<DisplayConfirmation>();
const confirmationDialog = ref<HTMLDialogElement>();
let confirmationTrigger: HTMLElement | undefined;
async function askConfirmation(request: DisplayConfirmation) {
  if (confirmation.value || pointsTarget.value) return;
  confirmationTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  confirmation.value = request;
  await nextTick();
  confirmationDialog.value?.showModal();
}
async function finishConfirmation(accepted: boolean) {
  const request = confirmation.value;
  if (!request) return;
  const trigger = confirmationTrigger;
  confirmationDialog.value?.close();
  confirmation.value = undefined;
  confirmationTrigger = undefined;
  if (accepted) request.apply();
  await nextTick();
  restoreFocus(trigger, request.fallback);
}
function resetDisplayLayout() {
  if (!dock) return;
  void askConfirmation({ title: '恢复默认面板布局？', detail: '当前自定义布局将被替换，项目内容和参数会保留。', label: '恢复默认布局',
    apply: () => dock?.reset(), fallback: () => layoutButton.value });
}
function applyTree(kind: 'group' | 'duplicate' | 'remove' | 'show' | 'hide', ids: string[]) {
  if (!ids.length) return;
  if (kind === 'remove' && !ids.some(isDisplayMember)) {
    const targets = selectedDisplayRoots(project.value.nodes, ids);
    const paths = targets.map(node => tree.value.rows.get(node.id)?.path ?? node.name);
    const affected = layout.value.available ? `影响 ${displayAffectedCount(tree.value, ids)} 个展示物` : '展示物数量暂不可用';
    if (!targets.length) return;
    void askConfirmation({ title: '删除节点及其下级、对应动作轨道？', detail: [...paths, affected].join('\n'), label: '确认删除', danger: true,
      apply: () => applyTreeChange(kind, ids), fallback: () => host.value?.querySelector<HTMLElement>('.display-tree-root-row .display-tree-pick') ?? canvas.value });
    return;
  }
  applyTreeChange(kind, ids);
}
function applyTreeChange(kind: 'group' | 'duplicate' | 'remove' | 'show' | 'hide', ids: string[]) {
  mutateTree(draft => {
    if (kind === 'duplicate') selection.value = duplicateDisplayNodes(draft, ids);
    else if (kind === 'group') pick(groupDisplayNodes(draft, ids));
    else if (kind === 'remove') {
      removeDisplayNodes(draft, ids);
      const remaining = new Set(draft.nodes.map(node => node.id));
      selection.value = selection.value.filter(id => remaining.has(displaySourceId(id)));
    } else {
      for (const id of ids) {
        const node = draft.nodes.find(node => node.id === displaySourceId(id));
        if (!node) throw new Error('选中的展示节点已不存在');
        if (isDisplayMember(id)) {
          if (!canEditDisplayMember(node, id)) throw new Error('此成员的布局由共享配置决定');
          const index = Number(id.split('#')[1]);
          const patch = node.array!.overrides[index] ??= {};
          patch.visible = kind === 'show';
        } else node.visible = kind === 'show';
      }
    }
  });
}
function restore(key?: Property) {
  const array = node.value!.array!;
  for (const i of members.value) {
    const patch = array.overrides[i];
    if (!patch) continue;
    if (key) delete patch[key];
    if (!key || !Object.keys(patch).length) delete array.overrides[i];
  }
}
function trackOf(property: Property, id = activeId.value) {
  return action.value?.tracks.find(t => t.nodeId === id && t.property === property);
}
function makeTrack(property: Property, id: string) {
  const track = trackOf(property, id);
  if (track) return track;
  const created: DisplayTrack = { nodeId: id, property, keys: [] };
  action.value!.tracks.push(created);
  return created;
}
function keyAt(property: Property, id = activeId.value) {
  return trackOf(property, id)?.keys.find(k => k.tick === tick.value);
}
function edit(property: Property, value: Properties[Property], manual = false, ids = selection.value) {
  if (readOnlyMember.value) {
    error.value = '此成员的布局由共享配置决定。请选择共享配置，或在动作中编辑成员。';
    return;
  }
  if (playing.value) seek(tick.value);
  if (action.value && tick.value > action.value.duration) {
    error.value = '播放头已在错开预览区，请在单次动作时长内编辑';
    return;
  }
  for (const id of ids) {
    const src = project.value.nodes.find(n => n.id === id.split('#')[0]);
    if (!src) continue;
    if (action.value) {
      const key = keyAt(property, id);
      if (key) key.value = value;
      else if (autoKey.value || manual) {
        const track = makeTrack(property, id);
        const discrete = ['visible', 'resource', 'state'].includes(property);
        track.keys.push({ tick: tick.value, value, interpolation: discrete ? 'hold' : 'linear' });
        track.keys.sort((a,b) => a.tick - b.tick);
      } else error.value = '自动打帧已关闭，请先点击属性右侧的菱形';
    } else if (src.array && id.includes('#')) {
      const index = Number(id.split('#').at(-1));
      const patch = src.array.overrides[index] ??= {};
      Object.assign(patch, { [property]: value });
    } else Object.assign(src, { [property]: value });
  }
}
function toggleKey(property: Property) {
  const key = keyAt(property);
  if (key) {
    const track = trackOf(property)!;
    track.keys.splice(track.keys.indexOf(key), 1);
  } else edit(property, shown.value![property], true);
}
function sampleTimelineFrame(property: Property, time: number, target: string) {
  const clip = action.value;
  if (!clip || time > clip.duration || target !== activeId.value) return;
  let value: Properties[Property] | undefined;
  guard(() => {
    const member = isDisplayMember(target);
    // Record the pose at action-local time, not an individual member's delayed preview time.
    const localAction = { ...clip, loop: false };
    const nodes = project.value.nodes.map(node => ({ ...node, array: member && node.array
      ? { ...node.array, stagger: { ...node.array.stagger, order: 'together' as const } } : undefined }));
    const instance = evaluateScene({ ...project.value, nodes, actions: [localAction] }, time, clip.id, { camera: camera.value })
      .find(node => node.id === target);
    if (!instance) throw new Error('无法采样当前对象的动作姿态，请重新选择对象。');
    value = withoutPoint(instance)[property];
  });
  return value;
}
function updateExpression(axis: keyof Vec3, text: string) {
  const track = makeTrack(expressionProperty.value, activeId.value);
  track.expressions ??= {};
  if (text.trim()) track.expressions[axis] = text.trim();
  else delete track.expressions[axis];
}
function addVariable() {
  const key = variable.value.trim();
  if (!/^[A-Za-z_]\w*$/.test(key) || key in project.value.variables || ['age','tick','index','count','progress'].includes(key)) {
    error.value = '请输入不重复的变量名，使用字母、数字或下划线，不能以数字开头';
    return;
  }
  project.value.variables[key] = 0;
  variable.value = '';
}
let clock = 0;
function seek(time: number) {
  cancelAnimationFrame(clock);
  playing.value = false;
  tick.value = time === frame.value.end ? time : Math.min(frame.value.end, Math.max(0, Math.round(time)));
}
function play() {
  if (playing.value || !action.value) return seek(tick.value);
  if (tick.value >= frame.value.end) tick.value = 0;
  const start = performance.now() - tick.value * 50;
  playing.value = true;
  function advance(now: number) {
    const elapsed = (now - start) / 50;
    if (!action.value || (!action.value.loop && elapsed >= frame.value.end)) return seek(frame.value.end);
    tick.value = action.value.loop ? elapsed % frame.value.end : elapsed;
    clock = requestAnimationFrame(advance);
  }
  clock = requestAnimationFrame(advance);
}
function choose(id: string) {
  seek(0);
  actionId.value = id;
}
function addAction() {
  const item = createAction(`动作 ${project.value.actions.length + 1}`);
  project.value.actions.push(item);
  choose(item.id);
}
function reorder(delta: number) {
  const list = project.value.actions;
  const i = list.findIndex(a => a.id === actionId.value);
  if (list[i + delta]) list.splice(i + delta, 0, ...list.splice(i, 1));
}
function deleteAction() {
  const target = action.value;
  if (!target) return;
  void askConfirmation({ title: `删除动作「${target.name}」？`, detail: `将一并删除该动作的全部 ${target.tracks.length} 条轨道。`, label: '确认删除', danger: true,
    apply: () => {
      project.value.actions = project.value.actions.filter(a => a.id !== target.id);
      if (actionId.value === target.id) choose('');
    }, fallback: () => layoutButton.value });
}
let view: ReturnType<typeof mountViewport> | undefined;
let dock: DockingWorkspace | undefined;
const timelineShown = ref(true);
const separateTimeline = ref(false);
let layoutListener: { dispose(): void } | undefined;
function syncTimelinePanel() {
  const panel = dock?.api.getPanel('timeline');
  if (!panel) return;
  // A narrow layout shares this group with scene and inspector. It must never be hidden as a unit.
  separateTimeline.value = panel.group.size === 1 && panel.api.location.type === 'grid';
  timelineShown.value = panel.group.api.isVisible;
}
function toggleTimeline() {
  const panel = dock?.api.getPanel('timeline');
  if (!panel || panel.group.size !== 1 || panel.api.location.type !== 'grid') return;
  const group = panel.group.api;
  // Clear Dockview's pending initial size; the grid restores the current split, including sash gaps.
  if (group.isVisible) group.setSize({});
  group.setVisible(!group.isVisible);
  if (group.isVisible) panel.api.setActive();
  syncTimelinePanel();
}
const panels = { scene: '场景', resources: '资源', preview: '3D 视口', inspector: '属性', timeline: '动作时间线' };
let compact = false;
function layoutPanels(api: DockviewApi, el: HTMLElement) {
  function addPanel(id: keyof typeof panels, referencePanel?: string, direction?: Direction, inactive = false) {
    api.addPanel({ id, component: id, title: panels[id], inactive, ...(referencePanel && { position: { referencePanel, direction } }) });
  }
  addPanel('preview');
  addPanel('timeline','preview','below');
  addPanel('inspector',compact ? 'timeline' : 'preview', compact ? 'within' : 'right', compact);
  addPanel('scene',compact ? 'timeline' : 'preview',compact ? 'within' : 'left',compact);
  addPanel('resources','scene','within',true);
  if (!compact) {
    api.getPanel('scene')!.api.setSize({ width: Math.min(300, el.clientWidth * .23) });
    api.getPanel('inspector')!.api.setSize({ width: Math.min(375, el.clientWidth * .3) });
  }
  // Only the default layout reserves room for the ruler, XYZ and three visible lanes.
  const height = el.clientHeight;
  const minimum = el.clientWidth < 840 ? 340 : 294;
  api.getPanel('timeline')!.api.setSize({ height: compact ? height * .48 : Math.min(height * .46, Math.max(minimum, height * .29)) });
}
function mountPanels() {
  const rootEl = host.value!;
  if (!rootEl.clientWidth) return;
  const narrow = rootEl.clientWidth < 760;
  if (dock && narrow === compact) return;
  compact = narrow;
  layoutListener?.dispose();
  dock?.destroy();
  dock = new DockingWorkspace({ root: rootEl, editor: compact ? 'display-compact' : 'display', source: rootEl.querySelector<HTMLElement>('.display-body'), defaultLayout: layoutPanels,
    panels: Object.entries(panels).map(([id,title]) => ({id,title,selector:`[data-display-panel="${id}"]`})) });
  layoutListener = dock.api.onDidLayoutChange(syncTimelinePanel);
  syncTimelinePanel();
}
const panelResize = new ResizeObserver(mountPanels);
watch(canvas, el => {
  if (!el) return;
  mountPanels();
  panelResize.observe(host.value!);
  if (project.value.nodes.length) pick(project.value.nodes[0].id);
  guard(() => {
    let starts: { id: string; value: Vec3 }[] = [];
    view = mountViewport(el, root, { select: pick, camera: value => camera.value = value,
      error: message => renderError.value = message,
      drag(flag) {
        dragging.value = flag;
        starts = flag ? selectedItems.value.map(n => ({ id: n.id, value: { ...n[mode.value] } })) : [];
      },
      cancel() { starts = []; cancel(); },
      transform(property, delta) {
        for (const { id, value } of starts) {
          const next = { ...value };
          for (const axis of axes) next[axis] = property === 'scale' ? value[axis] * delta[axis] : value[axis] + delta[axis];
          edit(property, next, false, [id]);
        }
      } });
    view.focus(frame.value.nodes);
  });
}, { flush: 'post' });
watchEffect(() => {
  if (canvas.value && view) view.sync(frame.value.nodes, tick.value, current.value.instance, mode.value, local.value,
    !playing.value && !dragging.value && !readOnlyMember.value);
}, { flush: 'post' });
function shortcut(e: KeyboardEvent) {
  if (pointsTarget.value || confirmation.value || e.isComposing || e.defaultPrevented || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable], [role=dialog], [role=menu], .cp-select, .timeline-toggle')) return;
  const key = e.key.toLowerCase();
  if (dragging.value && e.target === canvas.value) {
    if (key !== 'escape') return;
    view?.cancel();
  } else if (e.ctrlKey || e.metaKey) {
    if (key === 'z' || key === 'y') step(e.shiftKey || key === 'y' ? 1 : -1);
    else if (key === 'd' && !(e.target as Element).closest('[data-display-panel="timeline"]')) applyTree('duplicate', selection.value);
    else if (key === 's') void command('save-project');
    else return;
  } else if ((e.target as Element).closest('[data-display-panel="timeline"]')) {
    if (key !== ' ' || e.target instanceof HTMLButtonElement) return;
    play();
  } else if (key === 'escape') {
    if (dragging.value) { cancel(); view?.cancel(); }
    else pick(isMember.value ? sourceId.value : node.value?.parentId || '');
  } else if (key === 'delete') applyTree('remove', selection.value);
  else if (key === ' ' && !(e.target instanceof HTMLButtonElement)) play();
  else if (key === 'arrowleft' || key === 'arrowright') seek(tick.value + (key === 'arrowleft' ? -1 : 1));
  else if (key === 'f') view?.focus(frame.value.nodes.filter(n => selection.value.includes(n.id)));
  else if (key === 'w' || key === 'e' || key === 'r') mode.value = key === 'w' ? 'position' : key === 'e' ? 'rotation' : 'scale';
  else return;
  e.preventDefault();
}
onBeforeUnmount(() => { cancelAnimationFrame(clock); panelResize.disconnect(); layoutListener?.dispose(); dock?.destroy(); view?.dispose(); });
</script>
<template>
  <main ref="host" class="display-editor" @keydown="shortcut">
    <header class="display-bar row">
      <strong><SharedIcon class="project-icon" name="coo-display" />Display</strong><span>{{ project.projectName }}</span>
      <button ref="layoutButton" :aria-pressed="!action" @click="choose('')">布局</button>
      <CustomSelect :model-value="actionId" aria-label="当前动作" @update:model-value="choose">
        <option value="">选择动作</option><option v-for="a in project.actions" :key="a.id" :value="a.id">{{ a.name }}</option>
      </CustomSelect>
      <label v-if="action"><input type="checkbox" v-model="autoKey" />自动打帧</label>
      <button v-if="separateTimeline" class="timeline-toggle" type="button" :aria-expanded="timelineShown"
        :title="timelineShown ? '收起动作时间线' : '展开动作时间线'" @click="toggleTimeline">
        <SharedIcon name="chevron-right" />时间线
      </button>
      <small>{{ notice }}</small>
      <button :disabled="!undoable" aria-label="撤销" title="撤销 (Ctrl+Z)" @click="step(-1)"><SharedIcon name="coo-undo" /></button>
      <button :disabled="!redoable" aria-label="重做" title="重做 (Ctrl+Shift+Z)" @click="step(1)"><SharedIcon name="coo-redo" /></button>
      <button aria-label="重置布局" title="重置布局" @click="resetDisplayLayout"><SharedIcon name="panels-top-left" /></button>
      <button :disabled="!ready" aria-label="保存" title="保存 (Ctrl+S)" @click="command('save-project')"><SharedIcon name="save" /></button>
      <button :disabled="!ready" aria-label="导出 Kotlin" title="导出 Kotlin" @click="command('export-kotlin')"><SharedIcon name="download" /></button>
    </header>
    <div class="row display-alert" v-if="problem" role="alert">{{ problem }}<button v-if="error" @click="error = ''">关闭</button></div>
    <div v-if="pointsFeedback" class="row display-feedback" role="status">
      {{ pointsFeedback }}<button type="button" @click="pointsFeedback = ''">关闭点集提示</button>
    </div>
    <div v-if="ready" class="display-body">
      <aside data-display-panel="scene">
        <DisplaySceneTree :project="project" :tree="tree" :selection="selection" :evaluated="layout.available"
          @select="selection = $event" @add="(kind, parent) => guard(() => add(kind, parent))"
          @apply="applyTree" @move="moveTree" @rename="renameTree" />
      </aside>
      <aside data-display-panel="resources">
        <label v-if="node?.kind === 'item' || node?.kind === 'block'"><input type="checkbox" v-model="replacing" />替换当前{{ kinds[node.kind] }}</label>
        <small v-if="!replacing">{{ resourceParent === undefined ? '添加前请选择一个共享节点或场景根' : `添加到 ${tree.rows.get(resourceParent || '')?.path || '场景根'}` }}。拖入视口会添加到场景根。</small>
        <DisplayExternalItems :root="root" :items="project.externalItems" :replacing="replaceItem" :disabled="externalDisabled"
          @imported="(id, item) => project.externalItems = { ...project.externalItems, [id]: item }"
          @use="id => selectResource({ kind: 'item', id })" />
        <small v-if="externalDisabled">外部资源按物品使用，请选择场景根、共享节点或可替换的物品。</small>
        <MinecraftResourceBrowser v-if="root" :workspace-root="root" :kind="replacing && (node?.kind === 'item' || node?.kind === 'block') ? node.kind : undefined" @select="selectResource" />
        <small v-else>在桌面工作区中可浏览原版资源。</small>
      </aside>
      <section data-display-panel="preview" @dragover.prevent @drop.prevent="drop">
        <canvas ref="canvas" aria-label="展示实体视口" tabindex="0" />
        <div class="row display-tools">
          <button v-for="tool in modes" :key="tool" :aria-pressed="mode === tool" :aria-label="labels[tool]" :title="`${labels[tool]}${modeShortcuts[tool]} · ${snapHint(tool)}`" @click="mode = tool">
            <SharedIcon :name="modeIcons[tool]" /><span class="tool-label">{{ labels[tool] }}</span>
          </button>
          <button @click="local = !local">{{ local ? '局部轴' : '世界轴' }}</button>
          <button title="全景" aria-label="全景" @click="view?.focus(frame.nodes)"><SharedIcon name="coo-focus" /><span class="tool-label">全景</span></button>
        </div>
        <small class="display-foot">{{ node?.name || '未选中' }}{{ isMember ? ` · 第 ${memberNumber(activeId)} 个` : '' }} · {{ action?.name || '初始布局' }} · {{ visibleObjects }} 个可见展示物<template v-if="node && !playing && !readOnlyMember"> · {{ snapHint(mode) }}</template></small>
      </section>
      <aside data-display-panel="inspector" @pointerdown.capture="dragging = !!($event.target as Element).closest('.numeric-input__stepper')" @pointerup.capture="dragging = false" @pointercancel.capture="cancel">
        <CollapsibleCard v-if="!node" title="工程">
          <label>名称<input class="input" v-model="project.projectName" /></label><label>包名<input class="input" v-model="project.packageName" /></label>
          <label>映射<CustomSelect v-model="project.mapping"><option value="mojmap">Mojmap</option><option value="yarn">Yarn</option></CustomSelect></label>
          <p>选择场景节点查看属性。移动 W · 旋转 E · 缩放 R · 聚焦 F</p>
        </CollapsibleCard>
        <template v-if="node && shown">
          <CollapsibleCard :title="selection.length > 1 ? `已选 ${selection.length} 个 · 批量编辑` : isMember ? `成员 · 第 ${memberNumber(activeId)} 个` : kinds[node.kind]">
            <template v-if="!isMember && selection.length === 1 && !action">
              <label>名称<input aria-label="节点名称" class="input" :value="node.name" @change="renameTree(node.id, ($event.target as HTMLInputElement).value)" /></label>
              <small>父级 {{ tree.rows.get(node.parentId || '')?.path || '场景根' }}。在场景树中拖动或使用「移动到父级」。</small>
              <label>朝向<CustomSelect aria-label="朝向" v-model="node.facing"><option v-for="(label, key) in facing" :key="key" :value="key">{{ label }}</option></CustomSelect></label>
              <label v-if="node.facing === 'lookAt'">目标<CustomSelect v-model="node.targetId"><option value="">选择目标</option><option v-for="n in project.nodes.filter(n => n !== node)" :key="n.id" :value="n.id">{{ n.name }}</option></CustomSelect></label>
              <template v-if="node.kind === 'item'">
                <label>显示方式<CustomSelect :model-value="node.itemContext || 'FIXED'" @update:model-value="node.itemContext = $event"><option v-for="context in contexts" :key="context">{{ context }}</option></CustomSelect></label>
                <label>附魔光效<input type="checkbox" v-model="node.glint" /></label>
              </template>
              <button v-if="!node.array" @click="enableArray">创建排列</button>
            </template>
            <DisplayFormationControl v-if="selection.length === 1" :nodes="project.nodes" :active-id="activeId"
              @enter="enterFormation" @shared="pick" />
            <small v-if="readOnlyMember">此成员的布局由共享配置决定。可在动作中编辑该成员。</small>
            <label>可见<input type="checkbox" :disabled="readOnlyMember" :checked="shown.visible" @change="edit('visible', !shown.visible)" /></label>
            <template v-if="node.kind === 'block' || node.kind === 'item'">
              <label>资源 ID<input class="input" aria-label="资源 ID" :disabled="readOnlyMember" :value="shown.resource" @change="changeId(($event.target as HTMLInputElement).value.trim())" /></label>
              <small v-if="project.externalItems?.[shown.resource]">外部物品：{{ project.externalItems[shown.resource].name }}。请在导出的 Kotlin 中搜索 TODO，替换 ItemStack。</small>
              <template v-if="node.kind === 'block'">
                <label v-for="(options, name) in block?.properties" :key="name">{{ name }}
                  <CustomSelect :disabled="readOnlyMember" :model-value="shown.state[name] ?? options[0]" @update:model-value="edit('state',{ ...shown!.state,[name]: $event })">
                    <option v-for="value in options[1]" :key="value">{{ value }}</option>
                  </CustomSelect>
                </label>
              </template>
            </template>
            <div class="row" v-if="action">
              <button v-for="p in discreteKeys" :key="p" :aria-pressed="!!keyAt(p)" :aria-label="`${labels[p]}关键帧`" :title="`${labels[p]}关键帧`" @click="toggleKey(p)">
                <SharedIcon :name="keyAt(p) ? 'coo-keyframe' : 'coo-keyframe-add'" />{{ labels[p] }}
              </button>
            </div>
            <div class="row" v-if="override && !action"><button v-for="(_, key) in override" :key="key" @click="restore(key)">恢复{{ labels[key] }}</button><button @click="restore()">全部恢复</button></div>
          </CollapsibleCard>
          <CollapsibleCard v-if="!readOnlyMember" title="变换">
            <div v-for="key in editableVectors" :key="key" :data-field="key">
              <div class="row"><span>{{ labels[key] }}</span><small v-if="trackOf(key)?.expressions">表达式</small><small v-else-if="trackOf(key)?.keys.length">关键帧</small>
                <button v-if="action" :title="`${labels[key]}关键帧`" :aria-label="`${labels[key]}关键帧`" :aria-pressed="!!keyAt(key)" @click="toggleKey(key)">
                  <SharedIcon :name="keyAt(key) ? 'coo-keyframe' : 'coo-keyframe-add'" />
                </button>
              </div>
              <div v-if="selectedItems.length > 1" class="mixed-axes"><div v-for="axis in axes" :key="axis">{{ axis.toUpperCase() }}<NumericInput :aria-label="`${labels[key]} ${axis}`" :model-value="mixedValue(key,axis)" placeholder="混合" @update:model-value="batchAxis(key,axis,$event)" /></div></div>
              <VectorInput v-else :model-value="formatGeneratorVectorValue('Vec3', shown[key])" :step="key === 'rotation' || key === 'modelRotation' ? 1 : .01" @update:model-value="edit(key,parseGeneratorVectorValue('Vec3',$event))" />
            </div>
          </CollapsibleCard>
          <DisplayArrayEditor v-if="node.array && (!isMember || member !== null)" :key="node.id" :array="node.array" :workspace-root="root" :active="member"
            :indices="members" :duration="action?.duration ?? 0" :references="references" @edit="openPoints()" @import="openPoints"
            @pick="pickMember" @detach="guard(() => pick(detachMember(project,sourceId,$event).id))" @error="error = $event" />
          <CollapsibleCard v-if="action" title="表达式与变量">
            <CustomSelect v-model="expressionProperty"><option v-for="key in editableVectors" :key="key" :value="key">{{ labels[key] }}</option></CustomSelect>
            <small>支持 age、progress、index、count 和变量。留空恢复原值。</small>
            <label v-for="axis in axes" :key="axis">{{ axis.toUpperCase() }}<input class="input" :value="trackOf(expressionProperty)?.expressions?.[axis]" @change="updateExpression(axis, ($event.target as HTMLInputElement).value)" /></label>
            <label v-for="(_,key) in project.variables" :key="key">{{ key }}<NumericInput v-model="project.variables[key]" /></label>
            <div class="row"><input class="input" placeholder="变量名" v-model="variable" /><button @click="addVariable">新增变量</button></div>
          </CollapsibleCard>
        </template>
      </aside>
      <section data-display-panel="timeline">
        <DisplayTimeline :action="action" :tick="playing ? Math.floor(tick) : tick" :end="frame.end" :target="activeId"
          :target-label="[tree.rows.get(activeId)?.path ?? node?.name, tree.rows.get(activeId)?.badge].filter(Boolean).join(' · ')"
          :selection-count="selection.length" :properties="timelineProperties" :sample="sampleTimelineFrame" :labels="labels" :playing="playing"
          @play="play" @seek="seek" @add="addAction" @remove="deleteAction" @shift="reorder" @drag="dragging = $event" @history="step" />
      </section>
    </div>
    <DisplayPointsEditor v-if="pointsTarget" ref="pointsEditor" :scope="JSON.stringify([draftProjectId, pointsTarget.id])"
      :label="pointsTarget.name" :original="pointsTarget.original" :imported="pointsTarget.imported" :commit="commitPoints"
      @close="closePoints" @detach-draft="error = $event" />
    <dialog v-if="confirmation" ref="confirmationDialog" class="display-confirmation" aria-labelledby="display-confirm-title"
      aria-describedby="display-confirm-detail" @cancel.prevent="finishConfirmation(false)" @keydown.stop>
      <strong id="display-confirm-title">{{ confirmation.title }}</strong>
      <p id="display-confirm-detail">{{ confirmation.detail }}</p>
      <div class="row confirmation-actions">
        <button type="button" class="btn secondary" autofocus @click="finishConfirmation(false)">取消</button>
        <button type="button" class="btn" :class="confirmation.danger ? 'danger' : 'primary'" @click="finishConfirmation(true)">{{ confirmation.label }}</button>
      </div>
    </dialog>
  </main>
</template>
