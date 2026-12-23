import * as Blockly from 'blockly/core';
import * as zh from 'blockly/msg/zh-hans';
import { TICK_ENTRY, isTickDataNode, isTickTerminal, type TickAction } from './tick-actions.ts';
import type { TickBlockLayout, TickGap } from './tick-blocks.ts';
import { loadTickWorkspace } from './tick-blockly.ts';

Blockly.setLocale(Object.fromEntries(Object.entries(zh).filter((pair): pair is [string, string] => typeof pair[1] === 'string')));
Blockly.Scrollbar.scrollbarThickness = matchMedia('(pointer: coarse)').matches ? 16 : 10;

export function createTickWorkspace(element: HTMLElement) {
  const workspace = Blockly.inject(element, {
    renderer: 'thrasos', sounds: false, trashcan: false, comments: false, collapse: false, disable: false,
    media: './', move: { scrollbars: true, drag: false, wheel: false },
    zoom: { controls: false, wheel: false, pinch: true, minScale: 0.25, maxScale: 2, scaleSpeed: 1.1 }
  });
  // 只有工程历史可撤销。独立的 Blockly 历史会遗漏外部参数和符号表编辑。
  workspace.MAX_UNDO = 0;
  workspace.configureContextMenu = options => { options.length = 0; };
  return workspace;
}

// 原生积木提供测量、拼接和拖动；Vue 表单直接挂到 Field 内，保留补全、微调和变量作用域。
class TickForm extends Blockly.FieldLabel {
  readonly host = document.createElement('div');
  private readonly frame = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  private readonly observer = new ResizeObserver(() => {
    const height = this.host.offsetHeight;
    if (height && height !== this.size_.height) {
      this.size_.height = height;
      this.forceRerender();
      this.onResize();
    }
  });

  constructor(label: string, width: number, private readonly onResize: () => void) {
    super(label);
    this.size_ = new Blockly.utils.Size(width, 36);
  }

  override initView() {
    this.frame.append(this.host);
    this.fieldGroup_!.append(this.frame);
    this.observer.observe(this.host);
  }

  protected override render_() {
    this.frame.setAttribute('width', String(this.size_.width));
    this.frame.setAttribute('height', String(this.size_.height));
  }

  override dispose() {
    this.observer.disconnect();
    super.dispose();
  }
}

export interface FormMount { id: string; host: HTMLElement; ports: Map<string, HTMLElement> }
export interface Snap extends TickGap { x: number; y: number; empty: boolean }

export function mountTickForms(workspace: Blockly.WorkspaceSvg, flow: TickAction[], layout: TickBlockLayout,
  family: (kind: string) => string, label: (kind: string) => string, onResize: () => void) {
  const forms = new Map<string, FormMount>();
  const fieldWidth = (kind: string) => isTickTerminal(kind) ? 232 : isTickDataNode(kind) ? 284 : 330;
  loadTickWorkspace(workspace, flow, (block, action) => {
    const id = block.id;
    const kind = action.kind;
    const root = (block as Blockly.BlockSvg).getSvgRoot();
    root.dataset.tickKind = kind;
    root.dataset.tickId = id;
    root.dataset.family = family(kind);
    if (kind === TICK_ENTRY) block.setMovable(false);
    const field = new TickForm(label(kind), fieldWidth(kind), onResize);
    block.appendDummyInput('header').appendField(field);
    forms.set(id, { id, host: field.host, ports: new Map() });
  }, (action, key, name) => {
    const field = new TickForm(name, fieldWidth(action.kind), onResize);
    forms.get(action.id!)!.ports.set(key, field.host);
    return field;
  });
  for (const { stacks } of layout.blocks.values()) {
    for (const stack of stacks) for (const item of stack.items) {
      const root = workspace.getBlockById(item.action.id!)!.getSvgRoot();
      root.dataset.arm = stack.port;
      root.dataset.owner = stack.owner;
    }
  }
  return [...forms.values()];
}

// 工具箱的点选/键盘落点与原生连接共用同一套几何，不以屏幕坐标推断程序结构。
export function tickSnaps(workspace: Blockly.WorkspaceSvg, layout: TickBlockLayout) {
  const result: Snap[] = [];
  for (const { stacks } of layout.blocks.values()) {
    for (const { owner, port, items } of stacks) {
      const parent = workspace.getBlockById(owner)!;
      let connection: Blockly.Connection | null | undefined = owner === TICK_ENTRY
        ? parent.nextConnection : parent.getInput(port)?.connection;
      for (let index = 0; connection; index++) {
        const empty = !items.length || (owner === TICK_ENTRY && index === 0 && items[0].action.kind === 'end');
        result.push({ owner, port, index, x: connection.x, y: connection.y, empty });
        connection = items[index] && workspace.getBlockById(items[index].action.id!)!.nextConnection;
      }
    }
  }
  return result;
}
