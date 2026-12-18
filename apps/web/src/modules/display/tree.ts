import { copySubtree, createNode, type DisplayNode, type DisplayProject, type EvaluatedNode } from './scene.ts';

export const displayKinds = { group: '组', anchor: '挂点', item: '物品', block: '方块' };
export const displayTreeRoot = '';
export const displaySourceId = (id: string) => id.split('#')[0];
export const isDisplayMember = (id: string) => id.includes('#');
export const memberNumber = (id: string) => id.split('#').slice(1).map(index => Number(index) + 1).join(' / ');

export interface DisplayTreeRow {
  id: string;
  parent: string;
  node: DisplayNode;
  label: string;
  badge: string;
  path: string;
  count: number;
  visible: boolean;
  inheritedHidden: boolean;
}

export function indexDisplayNodes(nodes: DisplayNode[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const children = new Map<string, DisplayNode[]>();
  for (const node of nodes) {
    const parent = node.parentId ?? displayTreeRoot;
    const list = children.get(parent) ?? [];
    list.push(node);
    children.set(parent, list);
  }
  return { byId, children };
}

export function canEditDisplayMember(node: DisplayNode, id: string) {
  return Boolean(node.array) && id.split('#').length === 2;
}

export function buildDisplayTree(nodes: DisplayNode[], evaluated: EvaluatedNode[]) {
  const { byId, children } = indexDisplayNodes(nodes);
  const rows = new Map<string, DisplayTreeRow>();
  const branches = new Map<string, string[]>();
  const affected = new Map<string, string[]>();
  const instances = new Map<string, EvaluatedNode[]>();
  const realized = new Map(evaluated.map(node => [node.id, node]));
  function record(id: string, drawable: string) {
    const list = affected.get(id) ?? [];
    list.push(drawable);
    affected.set(id, list);
  }
  for (const node of evaluated) {
    if (isDisplayMember(node.id)) {
      const members = instances.get(node.sourceId) ?? [];
      members.push(node);
      instances.set(node.sourceId, members);
    }
    if (node.kind !== 'item' && node.kind !== 'block') continue;
    for (let ancestor: EvaluatedNode | undefined = node; ancestor; ancestor = realized.get(ancestor.parentId ?? '')) {
      record(ancestor.id, node.id);
      if (ancestor.id !== ancestor.sourceId) record(ancestor.sourceId, node.id);
    }
  }
  const layoutVisibility = new Map<string, boolean>();
  function layoutVisible(instance: EvaluatedNode): boolean {
    const cached = layoutVisibility.get(instance.id);
    if (cached !== undefined) return cached;
    const node = byId.get(instance.sourceId)!;
    const own = instance.index === null ? node.visible : (node.array?.overrides[instance.index]?.visible ?? node.visible);
    const parent = realized.get(instance.parentId ?? '');
    const visible = own && (!parent || layoutVisible(parent));
    layoutVisibility.set(instance.id, visible);
    return visible;
  }
  function memberPath(instance: EvaluatedNode) {
    const pieces: string[] = [];
    for (let current: EvaluatedNode | undefined = instance; current; current = realized.get(current.parentId ?? '')) {
      const node = byId.get(current.sourceId)!;
      pieces.unshift(node.array ? `${node.name} [${current.index! + 1}]` : node.name);
    }
    return `场景根 / ${pieces.join(' / ')}`;
  }
  function visit(parent: string, path: string, underArray: boolean, parentHidden: boolean) {
    const ids: string[] = [];
    for (const node of children.get(parent) ?? []) {
      const ownPath = `${path} / ${node.name}`;
      const group = node.array || underArray;
      const members = instances.get(node.id) ?? [];
      rows.set(node.id, {
        id: node.id, parent, node, label: node.name, path: ownPath,
        badge: group ? '共享' : displayKinds[node.kind], count: affected.get(node.id)?.length ?? 0,
        visible: node.visible, inheritedHidden: parentHidden
      });
      ids.push(node.id);
      visit(node.id, ownPath, Boolean(group), parentHidden || !node.visible);
      const branch = branches.get(node.id) ?? [];
      for (const instance of members) {
        const number = memberNumber(instance.id);
        const label = `第 ${number} 个`;
        const inherited = realized.get(instance.parentId ?? '');
        rows.set(instance.id, {
          id: instance.id, parent: node.id, node, label, path: memberPath(instance),
          badge: '成员', count: affected.get(instance.id)?.length ?? 0,
          visible: (instance.index === null ? undefined : node.array?.overrides[instance.index]?.visible) ?? node.visible,
          inheritedHidden: !!inherited && !layoutVisible(inherited)
        });
        branch.push(instance.id);
      }
      if (branch.length) branches.set(node.id, branch);
    }
    if (ids.length) branches.set(parent, ids);
  }
  visit(displayTreeRoot, '场景根', false, false);
  return { rows, branches, affected, count: evaluated.filter(node => node.kind === 'block' || node.kind === 'item').length };
}

export function selectedDisplayRoots(nodes: DisplayNode[], ids: string[]) {
  const { byId, children } = indexDisplayNodes(nodes);
  const wanted = new Set(ids.filter(id => !isDisplayMember(id) && byId.has(id)));
  const roots: DisplayNode[] = [];
  function visit(parent: string) {
    for (const node of children.get(parent) ?? []) {
      if (wanted.has(node.id)) roots.push(node);
      else visit(node.id);
    }
  }
  visit(displayTreeRoot);
  return roots;
}

function collectSubtree(nodes: DisplayNode[], roots: DisplayNode[]) {
  const { children } = indexDisplayNodes(nodes);
  const affected = new Set(roots.map(node => node.id));
  for (const id of affected) for (const child of children.get(id) ?? []) affected.add(child.id);
  return affected;
}

export function displayAffectedCount(tree: ReturnType<typeof buildDisplayTree>, ids: string[]) {
  const affected = new Set<string>();
  for (const id of ids) for (const object of tree.affected.get(id) ?? []) affected.add(object);
  return affected.size;
}

export type DisplayPlacement = { parentId: string | null; siblingId?: string; after?: boolean };

export function displayMoveProblem(project: DisplayProject, roots: DisplayNode[], placement: DisplayPlacement) {
  if (!roots.length) return '请选择要移动的场景节点';
  const { byId } = indexDisplayNodes(project.nodes);
  const { parentId, siblingId } = placement;
  if (parentId && !byId.has(parentId)) return '目标父级已不存在';
  if (siblingId && byId.get(siblingId)?.parentId !== parentId) return '目标位置已变化';
  const subtree = collectSubtree(project.nodes, roots);
  if ((parentId && subtree.has(parentId)) || (siblingId && subtree.has(siblingId))) return '不能把节点移入自身或自己的子树';
  if (roots.every(node => node.parentId === parentId)) return '';

  function arrayAncestors(id: string | null) {
    const path: string[] = [];
    for (let parent = id; parent; parent = byId.get(parent)!.parentId) if (byId.get(parent)!.array) path.push(parent);
    return path.join('#');
  }
  const changingArrays = roots.filter(node => arrayAncestors(node.parentId) !== arrayAncestors(parentId));
  if (changingArrays.length) {
    const changed = collectSubtree(project.nodes, changingArrays);
    const references = project.actions.flatMap(action => action.tracks.map(track => track.nodeId))
      .concat(project.nodes.flatMap(node => node.targetId ? [node.targetId] : []));
    if (references.some(id => isDisplayMember(id) && changed.has(displaySourceId(id)))) {
      return '目标会改变排列层级。请先处理移动范围内按成员序号绑定的动作或朝向';
    }
    const lookAt = project.nodes.some(node => node.facing === 'lookAt' && node.targetId
      && (changed.has(node.id) || changed.has(displaySourceId(node.targetId))));
    if (lookAt) return '目标会改变排列层级。请先解除移动范围相关的朝向目标';
  }
  // A look-at dependency can close a loop even when the parent links alone form a tree.
  const visited = new Set<string>();
  const pending = parentId ? [parentId] : [];
  for (const id of pending) {
    if (subtree.has(id)) return '移动会造成父级与朝向目标之间的依赖循环';
    if (visited.has(id)) continue;
    visited.add(id);
    const node = byId.get(id);
    if (node?.parentId) pending.push(node.parentId);
    if (node?.facing === 'lookAt' && node.targetId) pending.push(displaySourceId(node.targetId));
  }
  return '';
}

export function moveDisplayNodes(project: DisplayProject, ids: string[], placement: DisplayPlacement) {
  if (ids.some(isDisplayMember)) throw new Error('成员的父级由共享配置决定');
  const roots = selectedDisplayRoots(project.nodes, ids);
  const problem = displayMoveProblem(project, roots, placement);
  if (problem) throw new Error(problem);
  if (!placement.siblingId && roots.every(node => node.parentId === placement.parentId)) return;
  const { byId, children } = indexDisplayNodes(project.nodes);
  const moving = new Set(roots.map(node => node.id));
  const siblings = (children.get(placement.parentId ?? displayTreeRoot) ?? []).filter(node => !moving.has(node.id));
  const index = placement.siblingId
    ? siblings.findIndex(node => node.id === placement.siblingId) + Number(placement.after ?? false)
    : siblings.length;
  siblings.splice(index, 0, ...roots);
  // The serialized node order is the sibling order. Preserve the order of unrelated branches.
  const rest = project.nodes.filter(node => !moving.has(node.id));
  const following = siblings[index + roots.length];
  const preceding = siblings[index - 1];
  const insert = following ? rest.indexOf(following) : preceding ? rest.indexOf(preceding) + 1
    : placement.parentId ? rest.indexOf(byId.get(placement.parentId)!) + 1 : rest.length;
  const originalOrder = children.get(placement.parentId ?? displayTreeRoot) ?? [];
  if (roots.every(node => node.parentId === placement.parentId) && siblings.every((node, i) => originalOrder[i] === node)) return;
  for (const node of roots) node.parentId = placement.parentId;
  rest.splice(insert, 0, ...roots);
  project.nodes = rest;
}

export function displayGroupProblem(roots: DisplayNode[]) {
  if (roots.length < 2) return '请选择同级的至少两个独立节点';
  if (roots.some(node => node.parentId !== roots[0].parentId)) return '请选择同一父级下的节点，或先将它们移至同一父级';
  return '';
}

export function groupDisplayNodes(project: DisplayProject, ids: string[]) {
  if (ids.some(isDisplayMember)) throw new Error('成员由排列管理，不能直接成组');
  const roots = selectedDisplayRoots(project.nodes, ids);
  const problem = displayGroupProblem(roots);
  if (problem) throw new Error(problem);
  const first = roots[0];
  const group = createNode('group', '新组', first.parentId);
  project.nodes.splice(project.nodes.indexOf(first), 0, group);
  for (const node of roots) node.parentId = group.id;
  return group.id;
}

export function displayFormationControl(nodes: DisplayNode[], id: string) {
  const { byId, children } = indexDisplayNodes(nodes);
  function soleArray(group: DisplayNode | undefined) {
    if (group?.kind !== 'group' || group.array) return;
    const list = children.get(group.id);
    if (list?.length === 1 && list[0].array) return list[0];
  }

  let source = byId.get(displaySourceId(id));
  const controlled = soleArray(source);
  if (controlled) return { source: controlled, group: source };
  while (source && !source.array) source = byId.get(source.parentId ?? displayTreeRoot);
  if (!source) return;
  const parent = byId.get(source.parentId ?? displayTreeRoot);
  // Reuse only a non-repeating group dedicated to this arrangement; siblings must not move.
  return { source, group: soleArray(parent) === source ? parent : undefined };
}

export function enterDisplayFormation(project: DisplayProject, id: string) {
  const control = displayFormationControl(project.nodes, id);
  if (!control) throw new Error('请选择排列或排列成员');
  if (control.group) return control.group.id;
  const { source } = control;
  // Keep the same array ancestry: generated IDs, indexed tracks and references are unchanged.
  const group = createNode('group', `整体 · ${source.name}`, source.parentId);
  // Use the shared layout pivot in parent space. A pivot alone leaves the group matrix unchanged.
  group.pivot = {
    x: source.position.x + source.pivot.x,
    y: source.position.y + source.pivot.y,
    z: source.position.z + source.pivot.z
  };
  project.nodes.splice(project.nodes.indexOf(source), 0, group);
  source.parentId = group.id;
  return group.id;
}

export function duplicateDisplayNodes(project: DisplayProject, ids: string[]) {
  if (ids.some(isDisplayMember)) throw new Error('成员可以先在排列属性中独立出来，再复制独立对象');
  const roots = selectedDisplayRoots(project.nodes, ids);
  const original = indexDisplayNodes(project.nodes);
  const mapping = new Map<string, DisplayNode>();
  const copies = roots.map(root => ({ root, copy: copySubtree(project, root.id) }));
  const copied = indexDisplayNodes(project.nodes);
  function pair(before: DisplayNode, after: DisplayNode) {
    mapping.set(before.id, after);
    (original.children.get(before.id) ?? []).forEach((node, i) => pair(node, copied.children.get(after.id)![i]));
  }
  for (const { root, copy } of copies) pair(root, copy);
  for (const [id, copy] of mapping) {
    const target = original.byId.get(id)!.targetId;
    if (!target) continue;
    const source = displaySourceId(target);
    const newTarget = mapping.get(source);
    if (newTarget) copy.targetId = newTarget.id + target.slice(source.length);
  }
  for (const { root, copy } of copies) {
    project.nodes.splice(project.nodes.indexOf(copy), 1);
    project.nodes.splice(project.nodes.indexOf(root) + 1, 0, copy);
  }
  return copies.map(item => item.copy.id);
}

export function removeDisplayNodes(project: DisplayProject, ids: string[]) {
  if (ids.some(isDisplayMember)) throw new Error('成员可以在属性中单独隐藏。删除整组须明确选中共享配置');
  const removed = collectSubtree(project.nodes, selectedDisplayRoots(project.nodes, ids));
  const dependent = project.nodes.find(node => !removed.has(node.id) && node.targetId && removed.has(displaySourceId(node.targetId)));
  if (dependent) throw new Error(`请先解除 ${dependent.name} 的目标引用`);
  project.nodes = project.nodes.filter(node => !removed.has(node.id));
  for (const action of project.actions) action.tracks = action.tracks.filter(track => !removed.has(displaySourceId(track.nodeId)));
}
