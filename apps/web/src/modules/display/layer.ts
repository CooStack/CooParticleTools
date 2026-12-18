import { BoxGeometry, Group, Mesh, MeshBasicMaterial, type Scene } from 'three';
import { createMinecraftObject, type GridBlend } from '../minecraft/renderer';
import type { EvaluatedNode } from './scene';

type Visual = EvaluatedNode & { clipId?: string };
type Model = Awaited<ReturnType<typeof createMinecraftObject>>;
type Slot = { pivot: Group; signature: string };
type Resource = { users: Set<Group>; model?: Model; error?: string };

/** One matrix per draw. Resource loads may complete after a seek or document switch. */
export function createDisplayLayer(root: string, scene: Scene, onError: (message: string) => void, grid: GridBlend) {
  const group = new Group();
  group.name = 'display-layer';
  scene.add(group);
  const slots = new Map<string, Slot>();
  const resources = new Map<string, Resource>();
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
  function sync(nodes: Visual[], tick = 0) {
    current = nodes;
    currentTick = tick;
    const active = new Set<string>();
    for (const node of nodes) {
      if (!node.visible || (node.kind !== 'block' && node.kind !== 'item')) continue;
      const key = JSON.stringify([node.clipId, node.id]);
      active.add(key);
      const displayContext = node.itemContext?.toLowerCase().replace('_person', 'person').replace('_hand', 'hand');
      const request = { kind: node.kind, id: node.resource, state: node.state, displayContext, glint:node.glint } as const;
      const signature = JSON.stringify(request);
      const previous = slots.get(key);
      if (previous && previous.signature !== signature) remove(key, previous);
      if (!slots.has(key)) {
        const pivot = new Group();
        pivot.userData = { displayId: node.id, clipId: node.clipId };
        pivot.matrixAutoUpdate = false;
        group.add(pivot);
        slots.set(key, { pivot, signature });
        const resource = resources.get(signature) ?? load(signature, request);
        resource.users.add(pivot);
        attach(resource, pivot);
      }
      const { pivot } = slots.get(key)!;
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
  return { group, sync, dispose() {
    window.removeEventListener('minecraft-source-changed', reload);
    sync([]);
    group.removeFromParent();
    missing.dispose();
    warning.dispose();
  } };
}
