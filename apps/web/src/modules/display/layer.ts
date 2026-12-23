import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3, type Scene } from 'three';
import { createMinecraftObject, type GridBlend } from '../minecraft/renderer';
import type { EvaluatedNode } from './scene';

type Visual = EvaluatedNode & { clipId?: string };
type DrawPose = (clipId: string, node: EvaluatedNode) => void;
type Model = Awaited<ReturnType<typeof createMinecraftObject>>;
type Slot = { pivot: Group; signature: string; node: Visual; previous?: Visual };
type Resource = { users: Set<Group>; model?: Model; error?: string };

/** One matrix per draw. Resource loads may complete after a seek or document switch. */
export function createDisplayLayer(root: string, scene: Scene, onError: (message: string) => void, grid: GridBlend) {
  const group = new Group();
  group.name = 'display-layer';
  scene.add(group);
  const slots = new Map<string, Slot>();
  const moving: Slot[] = [];
  const position = new Vector3();
  const resources = new Map<string, Resource>();
  const externalKeys = new WeakMap<object, number>();
  let nextKey = 0;
  const missing = new BoxGeometry(0.75, 0.75, 0.75);
  const warning = new MeshBasicMaterial({ color: 0xff39ce, wireframe: true });
  let current: Visual[] = [];
  let currentTick = 0;
  let lastError = '';

  function report() {
    const messages = new Set<string>();
    for (const resource of resources.values()) if (resource.error) messages.add(resource.error);
    const text = [...messages].join(' · ');
    if (text !== lastError) onError(lastError = text);
  }
  function remove(key: string, slot: Slot) {
    slot.pivot.removeFromParent();
    resources.get(slot.signature)!.users.delete(slot.pivot);
    slots.delete(key);
  }
  function attach(resource: Resource, pivot: Group) {
    if (resource.model) pivot.add(resource.model.object.clone());
    else if (resource.error) pivot.add(new Mesh(missing, warning));
  }
  function load(signature: string, request: Parameters<typeof createMinecraftObject>[1]) {
    const resource: Resource = { users:new Set() };
    resources.set(signature, resource);
    createMinecraftObject(root, request, grid).then(model => {
      if (!resource.users.size) return model.dispose();
      resource.model = model;
      model.setTick(currentTick);
      for (const pivot of resource.users) attach(resource, pivot);
    }, error => {
      if (!resource.users.size) return;
      resource.error = `${request.id}：${error.message}`;
      for (const pivot of resource.users) attach(resource, pivot);
      report();
    });
    return resource;
  }
  function drawPose(clipId: string, node: EvaluatedNode) {
    const slot = slots.get(JSON.stringify([clipId, node.id]));
    if (!slot?.previous) return;
    slot.pivot.matrix.fromArray(node.modelMatrix);
    slot.pivot.matrixWorldNeedsUpdate = true;
  }
  function interpolate(alpha: number, sample?: (alpha: number, draw: DrawPose) => void) {
    if (!moving.length) return;
    for (const slot of moving) {
      const { pivot, previous, node } = slot;
      if (!previous) continue;
      // 从已提交的两帧采样，绝不以上次渲染结果为起点。暂停时还原整个模型矩阵。
      if (alpha === 0) pivot.matrix.fromArray(previous.modelMatrix);
      else if (alpha === 1) {
        pivot.matrix.fromArray(node.modelMatrix);
        slot.previous = undefined;
      } else pivot.matrix.setPosition(position.lerpVectors(previous.worldPosition, node.worldPosition, alpha));
      pivot.matrixWorldNeedsUpdate = true;
    }
    if (alpha > 0 && alpha < 1) sample?.(alpha, drawPose);
    if (alpha === 1) moving.length = 0;
  }
  function sync(nodes: Visual[], tick = 0, smooth = false) {
    moving.length = 0;
    current = nodes;
    currentTick = tick;
    const active = new Set<string>();
    for (const node of nodes) {
      if (!node.visible || (node.kind !== 'block' && node.kind !== 'item')) continue;
      const key = JSON.stringify([node.clipId, node.id]);
      active.add(key);
      const displayContext = node.itemContext?.toLowerCase().replace('_person', 'person').replace('_hand', 'hand');
      const request = { kind: node.kind, id: node.resource, state: node.state, displayContext, glint:node.glint } as const;
      // 素材按引用区分，避免每帧为排列中的每个成员序列化图片。
      const item = node.externalItem;
      if (item && !externalKeys.has(item)) externalKeys.set(item, ++nextKey);
      const signature = JSON.stringify(request) + (item ? externalKeys.get(item) : '');
      let slot = slots.get(key);
      if (!slot || slot.signature !== signature) {
        if (slot) remove(key, slot);
        const pivot = new Group();
        pivot.userData = { displayId: node.id, clipId: node.clipId };
        pivot.matrixAutoUpdate = false;
        group.add(pivot);
        slot = { pivot, signature, node };
        slots.set(key, slot);
        const resource = resources.get(signature) ?? load(signature, { ...request, externalItem: item });
        resource.users.add(pivot);
        attach(resource, pivot);
      } else {
        slot.previous = smooth ? slot.node : undefined;
        if (smooth) moving.push(slot);
      }
      slot.node = node;
      const { pivot } = slot;
      pivot.matrix.fromArray(node.modelMatrix);
      pivot.matrixWorldNeedsUpdate = true;
    }
    for (const [key, slot] of slots) if (!active.has(key)) remove(key, slot);
    for (const [signature, resource] of resources) {
      if (!resource.users.size) {
        resource.model?.dispose();
        resources.delete(signature);
      } else if (resource.model?.animated) resource.model.setTick(tick);
    }
    report();
  }
  function reload(event: Event) {
    if ((event as CustomEvent).detail.root !== root) return;
    const nodes = current, tick = currentTick;
    sync([]);
    sync(nodes, tick);
  }
  window.addEventListener('minecraft-source-changed', reload);
  return { group, sync, interpolate, dispose() {
    window.removeEventListener('minecraft-source-changed', reload);
    sync([]);
    group.removeFromParent();
    missing.dispose();
    warning.dispose();
  } };
}
