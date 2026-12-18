<script setup lang="ts">
import { ref, computed, nextTick, onBeforeUnmount, shallowRef, watch, watchEffect } from 'vue';
import type { DockviewApi, Direction } from 'dockview-core';
import { DockingWorkspace } from '../../modules/workspace/docking-workspace';
import { formatGeneratorVectorValue, parseGeneratorVectorValue } from '../../modules/generator/parameter-values';
import { actionDuration, arrayPoints, copySubtree, createAction, createArray, createNode, detachMember,
  evaluateScene, removeNode, reparentNode, type DisplayNode, type DisplayTrack, type NodeKind,
  type Property, type Properties, type Vec3, type EvaluatedNode } from '../../modules/display/scene';
import { mountViewport, type TransformMode } from '../../modules/display/viewport';
import MinecraftResourceBrowser from '../../modules/minecraft/MinecraftResourceBrowser.vue';
import { getMinecraftSource, minecraftResourceDragType, minecraftSourceChanged, resourceLocation,
  type MinecraftSelection, type MinecraftResource } from '../../modules/minecraft/resources';
import CustomSelect from '../CustomSelect.vue';
import NumericInput from '../NumericInput.vue';
import VectorInput from '../VectorInput.vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import DisplayArrayEditor from './DisplayArrayEditor.vue';
import DisplayPointsEditor from './DisplayPointsEditor.vue';
import { arrayReferences, validatedArrayPoints, type ArrayBuilder } from '../../modules/display/array-edit';
import DisplayTimeline from './DisplayTimeline.vue';
import { useDisplayProject } from './useDisplayProject';
import './display.css';

const pointsEditor = ref<InstanceType<typeof DisplayPointsEditor>>();
const pointsTarget = shallowRef<{ id: string; name: string; original: ArrayBuilder; imported?: ArrayBuilder }>();
const { project, root, ready, error, notice, dragging, command, cancel, step, undoable, redoable, draftProjectId, save } = useDisplayProject({
  active: () => !!pointsTarget.value,
  flush: () => pointsEditor.value?.flushDraft() ?? Promise.resolve(true)
});
const kinds = { group: '组', anchor: '挂点', item: '物品', block: '方块' };
const labels = { position: '位置', rotation: '旋转', scale: '缩放', pivot: '轴心', modelRotation: '模型修正', resource: '资源', visible: '可见', state: '方块状态' };
const modes = ['position', 'rotation', 'scale', 'pivot'] as const;
const vectors = [...modes, 'modelRotation'] as const;
const facing = { inherit: '继承父级', fixed: '固定', movement: '沿运动方向', lookAt: '看向目标', billboard: '面向相机' };
const contexts = ['FIXED','GROUND','GUI','HEAD','FIRST_PERSON_RIGHT_HAND','FIRST_PERSON_LEFT_HAND','THIRD_PERSON_RIGHT_HAND','THIRD_PERSON_LEFT_HAND'];
const host = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
const camera = ref<Vec3>();
const renderError = ref('');
const selection = ref<string[]>([]);
const activeId = computed(() => selection.value.at(-1) || '');
const sourceId = computed(() => activeId.value.split('#')[0]);
const node = computed(() => project.value.nodes.find(n => n.id === sourceId.value));
const mode = ref<TransformMode>('position');
const local = ref(true);
const actionId = ref('');
const action = computed(() => project.value.actions.find(a => a.id === actionId.value));
const tick = ref(0);
const playing = ref(false);
const autoKey = ref(true);
const variable = ref('');
const expressionProperty = ref<typeof vectors[number]>('position');
const axes = ['x', 'y', 'z'] as const;
const members = computed(() => selection.value.filter(id => id.startsWith(`${sourceId.value}#`)).map(id => Number(id.split('#').at(-1))));
const member = computed(() => node.value?.array && activeId.value.includes('#') ? members.value.at(-1) ?? null : null);
const override = computed(() => member.value === null ? undefined : node.value?.array?.overrides[member.value]);
const references = computed(() => node.value?.array ? arrayReferences(project.value, node.value) : { tracks: [], targets: [] });
const tree = computed(() => {
  const rows: { node: DisplayNode; depth: number }[] = [];
  function visit(parent: string | null, depth: number) {
    for (const child of project.value.nodes.filter(n => n.parentId === parent)) {
      rows.push({ node: child, depth });
      visit(child.id, depth + 1);
    }
  }
  visit(null, 0);
  return rows;
});
const frame = computed(() => {
  try {
    const end = action.value ? actionDuration(project.value, action.value) : 0;
    const args = [tick.value, action.value?.id, { camera: camera.value }] as const;
    const nodes = evaluateScene(project.value, ...args);
    let current = nodes.find(n => n.id === activeId.value);
    if (!current && node.value) {
      const base = { ...project.value, nodes: project.value.nodes.map(n => ({ ...n, array: undefined })) };
      current = evaluateScene(base, ...args).find(n => n.id === sourceId.value);
    }
    return { nodes, current, end, message: '' };
  } catch (reason) {
    return { nodes: [], current: undefined, end: action.value?.duration || 0, message: String(reason) };
  }
});
const problem = computed(() => error.value || frame.value.message || renderError.value);
function withoutPoint(n: EvaluatedNode) {
  if (!n.array || n.index === null) return n;
  const point = arrayPoints(n.array)[n.index];
  const position = { ...n.position };
  for (const axis of axes) position[axis] -= point[axis];
  return { ...n, position };
}
const shown = computed(() => frame.value.current ? withoutPoint(frame.value.current) : node.value);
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
function add(kind: NodeKind, resource?: MinecraftSelection, position?: Vec3) {
  const parent = node.value?.kind === 'group' && !position ? node.value.id : null;
  const item = createNode(kind, resource?.id.split(':').at(-1) || `${kinds[kind]} ${project.value.nodes.length + 1}`, parent);
  if (resource) { item.resource = resource.id; item.state = resource.state ?? {}; }
  if (position) item.position = position;
  project.value.nodes.push(item);
  pick(item.id);
}
function drop(e: DragEvent) {
  const data = e.dataTransfer?.getData(minecraftResourceDragType);
  if (!data) return;
  guard(() => {
    const resource = JSON.parse(data);
    if (!['block','item'].includes(resource.kind) || typeof resource.id !== 'string') throw new Error('无效的资源');
    add(resource.kind, resource, view?.ground(e));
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
function openPoints(imported?: ArrayBuilder) {
  const selected = node.value;
  if (!selected?.array || pointsTarget.value) return;
  error.value = '';
  cancelAnimationFrame(clock);
  playing.value = false;
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  pointsTarget.value = { id: selected.id, name: selected.name, original: selected.array.builder, imported };
}
async function closePoints() {
  pointsTarget.value = undefined;
  await nextTick();
  (returnFocus?.isConnected ? returnFocus : canvas.value)?.focus();
  returnFocus = undefined;
}
function confirmPointChanges(builder: ArrayBuilder) {
  const id = pointsTarget.value!.id;
  const selected = project.value.nodes.find(n => n.id === id);
  if (!selected?.array) throw new Error('原排列已不存在');
  const { array } = selected;
  const before = arrayPoints(array);
  const after = validatedArrayPoints(builder);
  if (before.length === after.length && before.every((p, i) => p.x === after[i].x && p.y === after[i].y && p.z === after[i].z)) return true;
  const { tracks, targets } = arrayReferences(project.value, selected);
  const overrides = Object.keys(array.overrides).map(Number);
  const stagger = array.stagger.indices ?? [];
  const referenced = new Set([...overrides, ...tracks, ...targets, ...stagger, ...array.excluded]);
  const invalid = [...referenced].filter(i => i >= after.length).length;
  return confirm(`排列点数 ${before.length} → ${after.length}。位置或生成顺序会变化，个别修改、动作轨道、错开成员、脱离标记和外部挂点仍按原序号关联。${invalid ? ` ${invalid} 个已配置序号将越界，原配置会保留。` : ''} 应用并返回？`);
}
async function commitPoints(builder: ArrayBuilder) {
  const { id, original } = pointsTarget.value!;
  const current = project.value.nodes.find(n => n.id === id)?.array;
  if (!current || current.builder !== original) throw new Error('原排列已变化，请保留草稿后重新打开。');
  const next = { ...project.value, nodes: project.value.nodes.map(n => n.id === id ? { ...n, array: { ...current, builder } } : n) };
  if (!await save(next)) throw new Error(error.value || 'Display 保存失败，可以重试');
  project.value = next;
  const count = validatedArrayPoints(builder).length;
  const previous = selection.value;
  const remaining = previous.filter(key => {
    const [source, ...path] = key.split('#');
    return source !== id || !path.length || Number(path.at(-1)) < count;
  });
  if (remaining.length !== previous.length) selection.value = remaining.length ? remaining : [id];
}
function selectedRoots() {
  const ids = new Set(selection.value.map(id => id.split('#')[0]));
  return project.value.nodes.filter(n => {
    if (!ids.has(n.id)) return false;
    let parent = n.parentId;
    while (parent) {
      if (ids.has(parent)) return false;
      parent = project.value.nodes.find(p => p.id === parent)!.parentId;
    }
    return true;
  });
}
function duplicate() {
  selection.value = selectedRoots().map(n => copySubtree(project.value, n.id).id);
}
function remove() {
  const targets = selectedRoots();
  if (!targets.length || !confirm(`删除 ${targets.map(n => n.name).join('、')} 和其子树、对应动作轨道？`)) return;
  guard(() => {
    const next = JSON.parse(JSON.stringify(project.value));
    targets.forEach(n => removeNode(next, n.id));
    project.value = next;
    pick('');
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
  tick.value = Math.min(frame.value.end, Math.max(0, Math.round(time)));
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
  if (!confirm(`删除动作 ${action.value!.name} 及其全部轨道？`)) return;
  project.value.actions = project.value.actions.filter(a => a.id !== actionId.value);
  choose('');
}
let view: ReturnType<typeof mountViewport> | undefined;
let dock: DockingWorkspace | undefined;
const panels = { scene: '场景', resources: '资源', preview: '3D 视口', inspector: '属性', timeline: '动作时间线' };
let compact = false;
function layout(api: DockviewApi, el: HTMLElement) {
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
  api.getPanel('timeline')!.api.setSize({ height: el.clientHeight * (compact ? .48 : .29) });
}
function mountPanels() {
  const rootEl = host.value!;
  if (!rootEl.clientWidth) return;
  const narrow = rootEl.clientWidth < 760;
  if (dock && narrow === compact) return;
  compact = narrow;
  dock?.destroy();
  dock = new DockingWorkspace({ root: rootEl, editor: compact ? 'display-compact' : 'display', source: rootEl.querySelector<HTMLElement>('.display-body'), defaultLayout: layout,
    panels: Object.entries(panels).map(([id,title]) => ({id,title,selector:`[data-display-panel="${id}"]`})) });
}
const panelResize = new ResizeObserver(mountPanels);
watch(canvas, el => {
  if (!el) return;
  mountPanels();
  panelResize.observe(host.value!);
  if (project.value.nodes.length) pick(project.value.nodes[0].id);
  guard(() => {
    view = mountViewport(el, root, { select: pick, camera: value => camera.value = value, drag: flag => dragging.value = flag,
      error: message => renderError.value = message, edit(property, value) {
        if (property === 'position' && member.value !== null) {
          const point = arrayPoints(node.value!.array!)[member.value];
          for (const axis of axes) value[axis] -= point[axis];
        }
        edit(property, value);
      } });
    view.focus(frame.value.nodes);
  });
}, { flush: 'post' });
watchEffect(() => {
  if (canvas.value && view) view.sync(frame.value.nodes, tick.value, frame.value.current, mode.value, local.value, !playing.value);
}, { flush: 'post' });
function shortcut(e: KeyboardEvent) {
  if (pointsTarget.value || e.isComposing || e.defaultPrevented || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable], [role=dialog], .cp-select')) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z' || key === 'y') step(e.shiftKey || key === 'y' ? 1 : -1);
    else if (key === 'd') duplicate();
    else if (key === 's') void command('save-project');
    else return;
  } else if (key === 'escape') {
    if (dragging.value) { cancel(); view?.cancel(); }
    else pick(member.value !== null ? sourceId.value : node.value?.parentId || '');
  } else if (key === 'delete' && member.value === null) remove();
  else if (key === ' ' && !(e.target instanceof HTMLButtonElement)) play();
  else if (key === 'arrowleft' || key === 'arrowright') seek(tick.value + (key === 'arrowleft' ? -1 : 1));
  else if (key === 'f') view?.focus(frame.value.nodes.filter(n => selection.value.includes(n.id)));
  else if (key === 'w' || key === 'e' || key === 'r') mode.value = key === 'w' ? 'position' : key === 'e' ? 'rotation' : 'scale';
  else return;
  e.preventDefault();
}
onBeforeUnmount(() => { cancelAnimationFrame(clock); panelResize.disconnect(); dock?.destroy(); view?.dispose(); });
</script>
<template>
  <main ref="host" class="display-editor" @keydown="shortcut">
    <header class="display-bar row">
      <strong>Display</strong><span>{{ project.projectName }}</span>
      <button :aria-pressed="!action" @click="choose('')">布局</button>
      <CustomSelect :model-value="actionId" aria-label="当前动作" @update:model-value="choose">
        <option value="">选择动作</option><option v-for="a in project.actions" :key="a.id" :value="a.id">{{ a.name }}</option>
      </CustomSelect>
      <label v-if="action"><input type="checkbox" v-model="autoKey" />自动打帧</label>
      <small>{{ notice }}</small>
      <button :disabled="!undoable" @click="step(-1)">撤销</button><button :disabled="!redoable" @click="step(1)">重做</button>
      <button @click="dock?.requestReset()">重置布局</button>
      <button :disabled="!ready" @click="command('save-project')">保存</button>
      <button :disabled="!ready" @click="command('export-kotlin')">导出 Kotlin</button>
    </header>
    <div class="row display-alert" v-if="problem" role="alert">{{ problem }}<button v-if="error" @click="error = ''">关闭</button></div>
    <div v-if="ready" class="display-body">
      <aside data-display-panel="scene">
        <div class="row"><button v-for="(title, kind) in kinds" :key="kind" @click="add(kind)">＋ {{ title }}</button></div>
        <p v-if="!tree.length">添加方块或物品，或从资源面板拖入视口。</p>
        <small v-else>{{ tree.length }} 个节点 · Shift 追加选择</small>
        <button v-for="row in tree" :key="row.node.id" class="display-node" :title="row.node.name" :aria-pressed="selection.includes(row.node.id) || row.node.id === sourceId" :style="{paddingLeft:`${8+row.depth*14}px`}" @click="pick(row.node.id,$event.shiftKey)">
          <small>{{ kinds[row.node.kind] }}</small><span>{{ row.node.name }}</span><small v-if="row.node.array">× {{ arrayPoints(row.node.array).length }}</small>
        </button>
        <div class="row" v-if="node && member === null">
          <button @click="duplicate">复制</button><button @click="remove">删除</button><button @click="pick('')">取消选择</button>
        </div>
      </aside>
      <aside data-display-panel="resources">
        <label v-if="node?.kind === 'item' || node?.kind === 'block'"><input type="checkbox" v-model="replacing" />替换当前{{ kinds[node.kind] }}</label>
        <MinecraftResourceBrowser :workspace-root="root" :kind="replacing && (node?.kind === 'item' || node?.kind === 'block') ? node.kind : undefined" @select="replacing && node?.kind === $event.kind ? replaceResource($event) : add($event.kind,$event)" />
      </aside>
      <section data-display-panel="preview" @dragover.prevent @drop.prevent="drop">
        <canvas ref="canvas" aria-label="展示实体视口" tabindex="0" />
        <div class="row display-tools">
          <button v-for="tool in modes" :key="tool" :aria-pressed="mode === tool" @click="mode = tool">{{ labels[tool] }}</button>
          <button @click="local = !local">{{ local ? '局部轴' : '世界轴' }}</button>
          <button @click="view?.focus(frame.nodes)">全景</button>
        </div>
        <small class="display-foot">{{ node?.name || '未选中' }}{{ member === null ? '' : ` · 第 ${member+1} 个` }} · {{ action?.name || '初始布局' }} · {{ frame.nodes.length }} 个对象</small>
      </section>
      <aside data-display-panel="inspector" @pointerdown.capture="dragging = !!($event.target as Element).closest('.numeric-input__stepper')" @pointerup.capture="dragging = false" @pointercancel.capture="cancel">
        <CollapsibleCard v-if="!node" title="工程">
          <label>名称<input class="input" v-model="project.projectName" /></label><label>包名<input class="input" v-model="project.packageName" /></label>
          <label>映射<CustomSelect v-model="project.mapping"><option value="mojmap">Mojmap</option><option value="yarn">Yarn</option></CustomSelect></label>
          <p>选择场景节点查看属性。移动 W · 旋转 E · 缩放 R · 聚焦 F</p>
        </CollapsibleCard>
        <template v-if="node && shown">
          <CollapsibleCard :title="selection.length > 1 ? `已选 ${selection.length} 个 · 批量编辑` : member === null ? kinds[node.kind] : `单独修改 · 第 ${member+1} 个`">
            <template v-if="member === null && selection.length === 1 && !action">
              <label>名称<input aria-label="节点名称" class="input" v-model="node.name" /></label>
              <label>父级<CustomSelect aria-label="父级" :model-value="node.parentId || ''" @update:model-value="guard(() => reparentNode(project, sourceId, $event || null))"><option value="">场景根</option><option v-for="n in project.nodes.filter(n => n !== node)" :key="n.id" :value="n.id">{{ n.name }}</option></CustomSelect></label>
              <label>朝向<CustomSelect aria-label="朝向" v-model="node.facing"><option v-for="(label, key) in facing" :key="key" :value="key">{{ label }}</option></CustomSelect></label>
              <label v-if="node.facing === 'lookAt'">目标<CustomSelect v-model="node.targetId"><option value="">选择目标</option><option v-for="n in project.nodes.filter(n => n !== node)" :key="n.id" :value="n.id">{{ n.name }}</option></CustomSelect></label>
              <template v-if="node.kind === 'item'">
                <label>显示方式<CustomSelect :model-value="node.itemContext || 'FIXED'" @update:model-value="node.itemContext = $event"><option v-for="context in contexts" :key="context">{{ context }}</option></CustomSelect></label>
                <label>附魔光效<input type="checkbox" v-model="node.glint" /></label>
              </template>
              <button v-if="!node.array" @click="enableArray">创建排列</button>
            </template>
            <label>可见<input type="checkbox" :checked="shown.visible" @change="edit('visible', !shown.visible)" /></label>
            <template v-if="node.kind === 'block' || node.kind === 'item'">
              <label>资源 ID<input class="input" aria-label="资源 ID" :value="shown.resource" @change="changeId(($event.target as HTMLInputElement).value.trim())" /></label>
              <template v-if="node.kind === 'block'">
                <label v-for="(options, name) in block?.properties" :key="name">{{ name }}
                  <CustomSelect :model-value="shown.state[name] ?? options[0]" @update:model-value="edit('state',{ ...shown!.state,[name]: $event })">
                    <option v-for="value in options[1]" :key="value">{{ value }}</option>
                  </CustomSelect>
                </label>
              </template>
            </template>
            <div class="row" v-if="action"><button v-for="p in (['visible','resource','state'] as const)" :key="p" :disabled="p === 'state' && node.kind !== 'block' || p === 'resource' && !node.resource" @click="toggleKey(p)">{{ keyAt(p) ? '◆' : '◇' }} {{ labels[p] }}</button></div>
            <div class="row" v-if="override && !action"><button v-for="(_, key) in override" :key="key" @click="restore(key)">恢复{{ labels[key] }}</button><button @click="restore()">全部恢复</button></div>
          </CollapsibleCard>
          <CollapsibleCard title="变换">
            <div v-for="key in vectors" :key="key" :data-field="key">
              <div class="row"><span>{{ labels[key] }}</span><small v-if="trackOf(key)?.expressions">表达式</small><small v-else-if="trackOf(key)?.keys.length">关键帧</small>
                <button v-if="action" :title="`${labels[key]}关键帧`" @click="toggleKey(key)">{{ keyAt(key) ? '◆' : '◇' }}</button>
              </div>
              <div v-if="selectedItems.length > 1" class="mixed-axes"><div v-for="axis in axes" :key="axis">{{ axis.toUpperCase() }}<NumericInput :aria-label="`${labels[key]} ${axis}`" :model-value="mixedValue(key,axis)" placeholder="混合" @update:model-value="batchAxis(key,axis,$event)" /></div></div>
              <VectorInput v-else :model-value="formatGeneratorVectorValue('Vec3', shown[key])" :step="key === 'rotation' || key === 'modelRotation' ? 1 : .01" @update:model-value="edit(key,parseGeneratorVectorValue('Vec3',$event))" />
            </div>
          </CollapsibleCard>
          <DisplayArrayEditor v-if="node.array" :key="node.id" :array="node.array" :workspace-root="root" :active="member"
            :indices="members" :duration="action?.duration ?? 0" :references="references" @edit="openPoints()" @import="openPoints"
            @pick="pickMember" @detach="guard(() => pick(detachMember(project,sourceId,$event).id))" @error="error = $event" />
          <CollapsibleCard v-if="action" title="表达式与变量">
            <CustomSelect v-model="expressionProperty"><option v-for="key in vectors" :key="key" :value="key">{{ labels[key] }}</option></CustomSelect>
            <small>支持 age、progress、index、count 和变量。留空恢复原值。</small>
            <label v-for="axis in axes" :key="axis">{{ axis.toUpperCase() }}<input class="input" :value="trackOf(expressionProperty)?.expressions?.[axis]" @change="updateExpression(axis, ($event.target as HTMLInputElement).value)" /></label>
            <label v-for="(_,key) in project.variables" :key="key">{{ key }}<NumericInput v-model="project.variables[key]" /></label>
            <div class="row"><input class="input" placeholder="变量名" v-model="variable" /><button @click="addVariable">新增变量</button></div>
          </CollapsibleCard>
        </template>
      </aside>
      <section data-display-panel="timeline">
        <DisplayTimeline :action="action" :tick="Math.floor(tick)" :end="frame.end" :target="activeId" :labels="labels" :playing="playing" @play="play" @seek="seek" @add="addAction" @remove="deleteAction" @shift="reorder" @drag="dragging = $event" />
      </section>
    </div>
    <DisplayPointsEditor v-if="pointsTarget" ref="pointsEditor" :scope="JSON.stringify([draftProjectId, pointsTarget.id])"
      :label="pointsTarget.name" :original="pointsTarget.original" :imported="pointsTarget.imported" :commit="commitPoints"
      :confirm-changes="confirmPointChanges" @close="closePoints" @detach-draft="error = $event" />
  </main>
</template>
