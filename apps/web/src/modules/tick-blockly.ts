import * as Blockly from 'blockly/core';
import { TICK_ENTRY, isTickDataNode, isTickTerminal, tickActionInputPorts, type TickAction } from './tick-actions.ts';
import {
  acceptsTickValue, describeTickBlocks, makeTickBlock, needsTickLoop, wireTickStatements,
  type TickBlock, type TickStack
} from './tick-blocks.ts';

// blockly/core 的 Node 条件入口导出 CommonJS 默认对象，浏览器入口导出 ESM 命名成员。
const core = Blockly;
const { Blocks, BlockSvg, Events, WorkspaceSvg } = core.default ?? core;
const ACTION = 'coo_tick_action';
const REFERENCE = 'coo_tick_reference';
const armLabels = { next: '如果成立', otherwise: '否则', body: '循环体' };

// 新增、删除、复制均由宿主负责，避免出现没有对应 TickAction 的 Blockly 节点。
const definition = {
  init(this: Blockly.Block) {
    this.setDeletable(false);
    this.contextMenu = false;
  },
  isDuplicatable: () => false
};
Blocks[ACTION] = definition;
Blocks[REFERENCE] = definition;

function valuePorts(action: TickAction) {
  return tickActionInputPorts(action).filter(port => acceptsTickValue(action, port));
}

function connect(socket: Blockly.Connection | null, plug: Blockly.Connection | null) {
  if (!socket || !plug || !socket.connect(plug)) throw new Error('无法还原积木连接，请检查动作和插槽');
}

export function loadTickWorkspace(
  workspace: Blockly.Workspace, flow: TickAction[], decorate?: (block: Blockly.Block, action: TickAction) => void,
  valueField?: (action: TickAction, key: string, label: string) => Blockly.Field
): void {
  const layout = describeTickBlocks(flow);
  if ('error' in layout) throw new Error(layout.error);
  if (layout.needsRepair) throw new Error('未连接的积木关系无效，请先修复');
  Events.disable();
  try {
    workspace.clear();
    const blocks = new Map<string, Blockly.Block>();
    const numbers = new Map(flow.map((action, index) => [action.id!, index + 1]));
    for (const action of flow) {
      const block = workspace.newBlock(ACTION, action.id);
      if (decorate) decorate(block, action);
      else block.appendDummyInput('header').appendField(action.kind);
      blocks.set(block.id, block);
      if (isTickDataNode(action.kind)) {
        block.setOutput(true);
        if (layout.shared.has(block.id)) block.setMovable(false);
      } else {
        if (action.kind !== TICK_ENTRY) block.setPreviousStatement(true);
        if (!isTickTerminal(action.kind)) block.setNextStatement(true);
      }
      for (const { key, label } of valuePorts(action)) {
        block.appendValueInput(`value:${key}`).appendField(valueField?.(action, key, label) ?? label);
      }
      if (action.kind !== TICK_ENTRY) {
        for (const { port } of makeTickBlock(action, false).stacks) block.appendStatementInput(port).appendField(armLabels[port]);
      }
      block.setInputsInline(false);
      if (block instanceof BlockSvg) block.initSvg();
    }

    // 每个分支的公共后继只挂在控制块的下沿，不能在两条臂中各创建一份。
    function attach(items: TickBlock[], socket: Blockly.Connection | null) {
      for (const { action, stacks } of items) {
        const block = blocks.get(action.id!)!;
        if (socket) connect(socket, block.previousConnection);
        for (const stack of stacks) attach(stack.items, block.getInput(stack.port)!.connection);
        socket = block.nextConnection;
      }
    }
    attach(layout.entry.stacks[0].items, blocks.get(TICK_ENTRY)!.nextConnection);
    for (const items of layout.looseStacks.values()) attach(items, null);

    // Blockly 值输出只允许一个父级。主栈首个使用处展示本体，其余引用使用锁定代理。
    for (const action of flow) {
      const parent = blocks.get(action.id!)!;
      for (const [key, id] of Object.entries(action.inputs || {})) {
        let child = blocks.get(id)!;
        const first = layout.firstUse.get(id);
        if (first ? first.owner !== parent.id || first.key !== key : child.outputConnection!.isConnected()) {
          child = workspace.newBlock(REFERENCE);
          child.data = id;
          child.setMovable(false);
          child.setOutput(true);
          child.appendDummyInput().appendField(`共用 #${numbers.get(id)}`);
          if (child instanceof BlockSvg) child.initSvg();
        }
        connect(parent.getInput(`value:${key}`)!.connection, child.outputConnection);
      }
    }
    if (workspace instanceof WorkspaceSvg) workspace.render();
  } finally {
    Events.enable();
  }
}

export function readTickWorkspace(workspace: Blockly.Workspace, flow: TickAction[]): { actions: TickAction[] } | { error: string } {
  const layout = describeTickBlocks(flow);
  if ('error' in layout) return layout;
  if (layout.needsRepair) return { error: '未连接的积木关系无效，请先修复' };
  const blocks = workspace.getAllBlocks(false);
  const byId = new Map(flow.map(action => [action.id!, action]));
  const unexpected = { error: '积木数量或类型已变化，请通过工具箱增删积木' };
  if (blocks.some(block => block.type !== REFERENCE && (block.type !== ACTION || !byId.has(block.id)))) return unexpected;
  const shared = { error: '共用值不能直接移动，请从参数槽单独取出' };
  const changed = new Map<string, TickAction>();
  for (const action of flow) {
    const block = workspace.getBlockById(action.id!);
    if (block?.type !== ACTION) return unexpected;
    const inputs = { ...action.inputs };
    let edited = false;
    for (const { key } of valuePorts(action)) {
      const child = block.getInputTargetBlock(`value:${key}`);
      const id = child?.type === REFERENCE ? child.data : child?.id;
      if (id === inputs[key]) continue;
      if (layout.shared.has(inputs[key]) || (id && layout.shared.has(id))) return shared;
      if (id) inputs[key] = id;
      else delete inputs[key];
      edited = true;
    }
    if (edited) {
      const copy: TickAction = { ...action, inputs };
      if (!Object.keys(inputs).length) delete copy.inputs;
      changed.set(block.id, copy);
    }
  }
  if (blocks.some(block => block.type === REFERENCE && (!block.getParent() || !block.data || !layout.shared.has(block.data)))) return shared;

  const entry = makeTickBlock(byId.get(TICK_ENTRY)!, false);
  const drafts: TickStack[] = [];
  const visited = new Set([TICK_ENTRY]);
  function readStack(first: Blockly.Block | null, stack: TickStack): boolean {
    for (let block = first; block; block = block.getNextBlock()) {
      const action = byId.get(block.id);
      if (!action || visited.has(block.id) || isTickDataNode(action.kind)) return false;
      visited.add(block.id);
      const item = makeTickBlock(action, stack.inLoop);
      stack.items.push(item);
      for (const arm of item.stacks) if (!readStack(block.getInputTargetBlock(arm.port), arm)) return false;
    }
    return true;
  }
  if (!readStack(workspace.getBlockById(TICK_ENTRY)!.getNextBlock(), entry.stacks[0])) return unexpected;
  if (entry.stacks[0].items.some(needsTickLoop)) return { error: '跳出和继续只能放在循环体内' };
  const activeCount = visited.size;
  for (const root of workspace.getTopBlocks(false)) {
    if (root.id === TICK_ENTRY || root.outputConnection) continue;
    const draft: TickStack = { ...entry.stacks[0], items: [] };
    if (!readStack(root, draft)) return unexpected;
    drafts.push(draft);
  }
  if (flow.some(action => !isTickDataNode(action.kind) && !visited.has(action.id!))) return unexpected;

  const actions = wireTickStatements(flow.map(action => changed.get(action.id!) ?? action), entry, drafts);
  if (actions.every((action, index) => action === flow[index])) return { actions: flow };
  const result = describeTickBlocks(actions);
  if ('error' in result) return result;
  if (result.needsRepair || result.blocks.size !== activeCount || result.looseStacks.size !== drafts.length) {
    return { error: '这样连接会使后续动作不可达，或形成无效的积木关系' };
  }
  return { actions };
}
