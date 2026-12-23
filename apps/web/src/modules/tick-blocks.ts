import {
  TICK_ENTRY, isTickDataNode, isTickLoop, isTickTerminal, tickActionInputPorts, tickFlowJoins, tickNodeOutputs,
  type TickAction
} from './tick-actions.ts';

export type TickArm = 'next' | 'otherwise' | 'body';
export interface TickGap { owner: string; port: TickArm; index: number }
export interface TickSocket { owner: string; key: string }
export interface TickStack { owner: string; port: TickArm; inLoop: boolean; items: TickBlock[] }
export interface TickBlock { action: TickAction; stacks: TickStack[] }
export type TickBlockLayout = {
  entry: TickBlock;
  blocks: Map<string, TickBlock>;
  firstUse: Map<string, TickSocket>;
  shared: Set<string>;
  looseValues: TickAction[];
  looseStatements: TickAction[];
  looseStacks: Map<string, TickBlock[]>;
  needsRepair: boolean;
};
type Problem = { error: string };
type Edit = { actions: TickAction[] } | Problem;

export function acceptsTickValue(action: TickAction, port: ReturnType<typeof tickActionInputPorts>[number]) {
  return !port.template && (action.kind !== 'value' || !!port.slotFor);
}

export function makeTickBlock(action: TickAction, inLoop: boolean): TickBlock {
  const stack = (port: TickArm): TickStack => ({ owner: action.id!, port, inLoop: inLoop || port === 'body', items: [] });
  const stacks = action.kind === TICK_ENTRY ? [stack('next')] : action.kind === 'branch'
    ? [stack('next'), stack('otherwise')] : isTickLoop(action.kind) ? [stack('body')] : [];
  return { action, stacks };
}

function indexFlow(flow: TickAction[]) {
  const byId = new Map<string, TickAction>();
  for (const action of flow) {
    if (!action.id?.trim() || byId.has(action.id) || (action.id === TICK_ENTRY) !== (action.kind === TICK_ENTRY)) return;
    byId.set(action.id, action);
  }
  if (byId.has(TICK_ENTRY)) return byId;
}

export function describeTickBlocks(flow: TickAction[]): TickBlockLayout | Problem {
  const byId = indexFlow(flow);
  if (!byId) return { error: '节点标识缺失或重复' };
  const entry = makeTickBlock(byId.get(TICK_ENTRY)!, false);
  const blocks = new Map([[TICK_ENTRY, entry]]);
  const firstUse = new Map<string, TickSocket>();
  const shared = new Set<string>();
  const used = new Set<string>();
  const parents = new Map<string, string[]>();
  // 未接入入口的草稿也可能引用同一个值；不能在移动或删除时悄悄断开它。
  for (const action of flow) {
    for (const id of tickNodeOutputs(action)) {
      if (!id) continue;
      const incoming = parents.get(id) || [];
      incoming.push(action.id!);
      parents.set(id, incoming);
    }
    for (const id of Object.values(action.inputs || {})) {
      if (used.has(id)) shared.add(id);
      used.add(id);
    }
  }
  // 先从主栈登记实际显示的参数，再检查草稿。正在访问的值暂记为不可用以识别环。
  const validInputs = new Map<TickAction, boolean>();
  const visitInputs = (action: TickAction, visible = false): boolean => {
    if (validInputs.has(action)) return validInputs.get(action)!;
    validInputs.set(action, false);
    const ports = action.inputs && tickActionInputPorts(action);
    for (const [key, id] of Object.entries(action.inputs || {})) {
      const input = byId.get(id);
      if (!input || !isTickDataNode(input.kind)) return false;
      if (parents.has(id)) shared.add(id);
      if (!ports?.some(port => port.key === key && acceptsTickValue(action, port))) return false;
      if (visible && !firstUse.has(id)) firstUse.set(id, { owner: action.id!, key });
      if (!visitInputs(input, visible)) return false;
    }
    validInputs.set(action, true);
    return true;
  };
  // 每个草稿、主栈和循环体都有自己的出口；循环体的末尾不接到循环外。
  const region = (first: string, stack: TickStack, members: Map<string, TickBlock>): boolean => {
    const joins = tickFlowJoins(first, id => {
      const action = byId.get(id);
      if (!action || isTickDataNode(action.kind) || action.kind === TICK_ENTRY) return;
      if (isTickTerminal(action.kind)) return [''];
      return action.kind === 'branch' ? [action.next || '', action.otherwise || ''] : [action.next || ''];
    });
    if (!joins) return false;
    const fill = (target: TickStack, id: string, stop: string): boolean => {
      while (id !== stop) {
        // 同一语句不能同时出现在两个分支内部，否则重新拼接会改变旧图的含义。
        if (!id || members.has(id)) return false;
        const action = byId.get(id)!;
        const block = makeTickBlock(action, target.inLoop);
        members.set(id, block);
        target.items.push(block);
        const next = joins.get(id)!.parent;
        for (const arm of block.stacks) {
          const start = action[arm.port] || '';
          if (!(arm.port === 'body' ? region(start, arm, members) : fill(arm, start, next))) return false;
        }
        id = next;
      }
      return true;
    };
    return fill(stack, first, '');
  };
  if (!region(entry.action.next || '', entry.stacks[0], blocks)) return { error: '存在交叉分支、跨循环连线或无效的执行路径' };
  for (const { action } of blocks.values()) {
    if (!visitInputs(action, true)) return { error: '参数连线有环、失效或指向不支持的插槽' };
  }
  const looseValues = flow.filter(action => isTickDataNode(action.kind) && !used.has(action.id!)
    && !parents.has(action.id!) && visitInputs(action));
  const detached = flow.filter(action => !isTickDataNode(action.kind) && !blocks.has(action.id!));
  const looseStatements: TickAction[] = [];
  const looseStacks = new Map<string, TickBlock[]>();
  let covered = 0;
  for (const root of detached) {
    if (parents.has(root.id!)) continue;
    const stack: TickStack = { ...entry.stacks[0], items: [] };
    const members = new Map<string, TickBlock>();
    if (!region(root.id!, stack, members)) continue;
    // 只有整段独占的执行栈能作为一个单元操作。与其他草稿汇合时不能猜测归属。
    if ([...members].some(([id, block]) => blocks.has(id) || used.has(id) || !visitInputs(block.action)
      || parents.get(id)?.some(parent => !members.has(parent)))) continue;
    looseStatements.push(root);
    looseStacks.set(root.id!, stack.items);
    covered += members.size;
  }
  const needsRepair = covered !== detached.length || flow.some(action => !visitInputs(action));
  return { entry, blocks, firstUse, shared, looseValues, looseStatements, looseStacks, needsRepair };
}

function stackIds(items: TickBlock[], ids = new Set<string>()): Set<string> {
  for (const block of items) {
    ids.add(block.action.id!);
    for (const stack of block.stacks) stackIds(stack.items, ids);
  }
  return ids;
}

function referencedByDraft(flow: TickAction[], layout: TickBlockLayout, ids: Set<string>) {
  return flow.some(item => !layout.blocks.has(item.id!) && (
    tickNodeOutputs(item).some(out => ids.has(out)) || Object.values(item.inputs || {}).some(out => ids.has(out))
  ));
}

function detach(layout: TickBlockLayout, block: TickBlock) {
  for (const parent of layout.blocks.values()) {
    for (const stack of parent.stacks) {
      const index = stack.items.indexOf(block);
      if (index === -1) continue;
      stack.items.splice(index, 1);
      return { stack, index };
    }
  }
}

export function needsTickLoop(block: TickBlock): boolean {
  if (isTickLoop(block.action.kind)) return false;
  return ['break', 'continue'].includes(block.action.kind) || block.stacks.some(stack => stack.items.some(needsTickLoop));
}

// 只重接执行边。保留原数组顺序、手动布局、未连接节点及参数引用。
export function wireTickStatements(flow: TickAction[], entry: TickBlock, drafts: TickStack[] = []): TickAction[] {
  const links = new Map<string, Partial<Record<TickArm, string>>>();
  function wire(stack: TickStack, exit: string): string {
    let next = exit;
    for (let i = stack.items.length - 1; i >= 0; i--) {
      const { action, stacks } = stack.items[i];
      if (!isTickTerminal(action.kind)) {
        const patch: Partial<Record<TickArm, string>> = { next };
        for (const arm of stacks) patch[arm.port] = wire(arm, arm.port === 'body' ? '' : next);
        links.set(action.id!, patch);
      }
      next = action.id!;
    }
    return next;
  }
  links.set(TICK_ENTRY, { next: wire(entry.stacks[0], '') });
  for (const draft of drafts) wire(draft, '');
  return flow.map(action => {
    const patch = links.get(action.id!);
    if (!patch || (Object.keys(patch) as TickArm[]).every(port => (action[port] || '') === patch[port])) return action;
    return { ...action, ...patch };
  });
}

export function placeTickBlock(flow: TickAction[], source: TickAction, gap: TickGap): Edit {
  const layout = describeTickBlocks(flow);
  if ('error' in layout) return layout;
  const target = layout.blocks.get(gap.owner)?.stacks.find(stack => stack.port === gap.port);
  if (!target || !Number.isInteger(gap.index) || gap.index < 0 || gap.index > target.items.length
    || !source.id || source.kind === TICK_ENTRY || isTickDataNode(source.kind)) {
    return { error: '请把动作放到语句之间' };
  }
  const existing = layout.blocks.get(source.id);
  const draft = layout.looseStacks.get(source.id);
  if (!existing && !draft && flow.some(item => item.id === source.id)) {
    return { error: '这段积木不是独立的草稿，请先修复连接' };
  }
  const items = draft || [existing || makeTickBlock(source, target.inLoop)];
  const ids = stackIds(items);
  if (ids.has(gap.owner)) return { error: '不能把积木放进自身' };
  if (!target.inLoop && items.some(needsTickLoop)) return { error: '跳出和继续只能放在循环体内' };
  let index = gap.index;
  const previous = existing && detach(layout, existing);
  if (previous?.stack === target) {
    if (previous.index < index) index--;
    if (previous.index === index) return { actions: flow };
  }
  if (existing && referencedByDraft(flow, layout, ids)) return { error: '未连接的动作仍指向这段积木，请先修复连接' };
  if ((index && isTickTerminal(target.items[index - 1].action.kind))
    || (isTickTerminal(items[items.length - 1].action.kind) && index !== target.items.length)) {
    return { error: '结束、跳出或继续必须在这段积木的末尾' };
  }
  target.items.splice(index, 0, ...items);
  const actions = wireTickStatements(existing || draft ? flow : [...flow, source], layout.entry);
  const result = describeTickBlocks(actions);
  if ('error' in result) return result;
  if (result.blocks.size !== layout.blocks.size + (existing ? 0 : ids.size)) return { error: '这样放置会让后续动作无法执行' };
  return { actions };
}

export function placeTickValue(flow: TickAction[], source: TickAction, socket: TickSocket): Edit {
  const layout = describeTickBlocks(flow);
  if ('error' in layout) return layout;
  const { owner, key } = socket;
  const target = flow.find(item => item.id === owner);
  if (!source.id || !isTickDataNode(source.kind) || !target
    || !tickActionInputPorts(target).some(port => port.key === key && acceptsTickValue(target, port))) {
    return { error: '请把值积木放到参数槽中' };
  }
  if (target.inputs?.[key] === source.id) return { actions: flow };
  if (target.inputs?.[key]) return { error: '请先取出原来的值积木' };
  if (layout.shared.has(source.id)) return { error: '此值被多处引用，请从参数槽单独取出' };
  const previous = layout.firstUse.get(source.id);
  const existing = flow.some(item => item.id === source.id);
  if (existing && !previous && !layout.looseValues.some(item => item.id === source.id)) {
    return { error: '请选择独立的值积木，或先修复连接' };
  }
  const actions = flow.map(action => {
    if (action.id !== previous?.owner && action !== target) return action;
    const inputs = { ...action.inputs };
    if (previous && action.id === previous.owner) delete inputs[previous.key];
    if (action === target) inputs[key] = source.id!;
    return { ...action, inputs };
  });
  if (!existing) actions.push(source);
  const result = describeTickBlocks(actions);
  if ('error' in result) return result;
  if (!result.firstUse.has(source.id)) return { error: '不能把值积木放进自身或它的参数里' };
  return { actions };
}

export function removeTickBlock(flow: TickAction[], id: string): Edit {
  const layout = describeTickBlocks(flow);
  if ('error' in layout) return layout;
  const block = layout.blocks.get(id);
  const stack = block ? [block] : layout.looseStacks.get(id);
  if (id === TICK_ENTRY || (!stack && !layout.firstUse.has(id) && !layout.looseValues.some(item => item.id === id))) {
    return { error: '请选择要删除的积木' };
  }
  if (layout.shared.has(id)) return { error: '此值被多处引用，请从参数槽单独取出' };
  const removed = stack ? stackIds(stack) : new Set([id]);
  if (block && referencedByDraft(flow, layout, removed)) {
    return { error: '未连接的动作仍指向这段积木，请先修复连接' };
  }
  if (block) detach(layout, block);
  const use = layout.firstUse.get(id);
  const rewired = block ? wireTickStatements(flow, layout.entry) : flow;
  const actions = rewired.filter(item => !removed.has(item.id!)).map(item => {
    if (!use || item.id !== use.owner) return item;
    const inputs = { ...item.inputs };
    delete inputs[use.key];
    return { ...item, inputs };
  });
  return { actions };
}

// 旧工程可能同时有多处问题。每次只改一个端口，不能要求其余部分已经能投影为积木。
export function repairTickLink(flow: TickAction[], owner: string, port: string, destination: string): Edit {
  const byId = indexFlow(flow);
  if (!byId) return { error: '节点标识缺失或重复' };
  const source = byId.get(owner);
  if (!source) return { error: '找不到要修复的积木' };
  if (port !== 'next' && port !== 'otherwise' && port !== 'body') {
    if (destination !== '' || !source.inputs || !Object.hasOwn(source.inputs, port)) {
      return { error: '只能断开已有的参数连接' };
    }
    const inputs = { ...source.inputs };
    delete inputs[port];
    return { actions: flow.map(item => item === source ? { ...item, inputs } : item) };
  }
  if (isTickDataNode(source.kind) || isTickTerminal(source.kind)
    || (port === 'otherwise' && source.kind !== 'branch') || (port === 'body' && !isTickLoop(source.kind))) {
    return { error: '这块积木没有该执行出口' };
  }
  if (destination !== '') {
    const target = byId.get(destination);
    if (!target || target.kind === TICK_ENTRY || isTickDataNode(target.kind)) return { error: '请选择已有的动作积木' };
    const pending = [target];
    const seen = new Set<TickAction>();
    while (pending.length) {
      const item = pending.pop()!;
      if (item === source) return { error: '这样连接会形成执行环' };
      if (seen.has(item)) continue;
      seen.add(item);
      for (const id of tickNodeOutputs(item)) {
        const next = byId.get(id);
        if (next) pending.push(next);
      }
    }
  }
  if ((source[port] || '') === destination) return { actions: flow };
  return { actions: flow.map(item => item === source ? { ...item, [port]: destination } : item) };
}
