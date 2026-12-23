import { compileTickExpression, emitTickExpression, evaluateTickExpression, fitTickExpression, scanTickPlaceholders, type TickExpression } from './tick-expression.ts';

const numberTypes = new Set(['Int', 'Float', 'Double']);
const operators: Record<string, string> = { set: '=', add: '+', subtract: '-', multiply: '*', divide: '/', modulo: '%' };
const numericActions = new Set(Object.keys(operators));
export const tickVectorTypes = ['Vec3', 'RelativeLocation', 'Vector3f'];
const vectorType = (type?: string) => tickVectorTypes.includes(type || '');
const scalarType = (type?: string) => numberTypes.has(type || '');
const valueType = (type: string) => scalarType(type) || vectorType(type) || type === 'String' || type === 'Boolean';
const listElement = (type?: string) => /^List<(\w+)>$/.exec(type || '')?.[1];
const supportedType = (type: string) => valueType(type) || valueType(listElement(type) || '');
const transformActions = new Set(['translate', 'rotate', 'scale', 'scaleBy']);
const loopKinds = new Set(['for', 'while', 'foreach']);
const transferKinds = new Set(['break', 'continue', 'end']);
export const isTickLoop = (kind: string) => loopKinds.has(kind);
export const isTickTerminal = (kind: string) => transferKinds.has(kind);
export const isTickAssignment = (kind: string) => numericActions.has(kind) || kind === 'convert';
const inputKeys = ['value', 'angle', 'condition', 'start', 'end', 'step', 'collection'];
const MAX_TICK_FLOW_STEPS = 4096;
const kotlinKeywords = new Set('as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(' '));

export interface TickAction {
  kind: string; target: string; amount: number; vector: { x: number; y: number; z: number }; from: number; until: number;
  id?: string; next?: string; otherwise?: string; x?: number; y?: number;
  comparison?: string; source?: string; operand?: string; angleOperand?: string; text?: string;
  angleUnit?: 'rad';
  expressions?: Record<string, string>; inputs?: Record<string, string>; body?: string; valueType?: string; localName?: string;
  positiveOnly?: boolean;
}
export const tickDataModules = [
  { name: '算术', items: [
    ['mathAdd', '加法 (+)', '%1 + %2', ['0', '0']], ['mathSubtract', '减法 (-)', '%1 - %2', ['0', '0']],
    ['mathMultiply', '乘法 (*)', '%1 * %2', ['0', '1']], ['mathDivide', '除法 (/)', '%1 / %2', ['0', '1']],
    ['mathModulo', '取余 (%)', '%1 % %2', ['0', '1']]
  ] },
  { name: '数学函数', items: [
    ['mathSin', '正弦 (sin)', 'sin(%1)', ['0.0']], ['mathCos', '余弦 (cos)', 'cos(%1)', ['0.0']],
    ['mathAbs', '绝对值 (abs)', 'abs(%1)', ['0.0']], ['mathSqrt', '平方根 (sqrt)', 'sqrt(%1)', ['0.0']],
    ['mathMin', '最小值 (min)', 'min(%1, %2)', ['0.0', '0.0']], ['mathMax', '最大值 (max)', 'max(%1, %2)', ['0.0', '0.0']],
    ['mathDegToRad', '角度转弧度', 'degToRad(%1)', ['0.0']]
  ] },
  { name: '向量', items: [
    ['vectorBuild', '构造向量', 'Vec3(%1, %2, %3)', ['0', '0', '0']],
    ['vectorLength', '向量长度', '%1.length()', ['Vec3(0, 0, 0)']],
    ['vectorLengthSquared', '长度平方', '%1.lengthSquared()', ['Vec3(0, 0, 0)']],
    ['vectorNormalize', '归一化', '%1.normalize()', ['Vec3(0, 0, 0)']],
    ['vectorDot', '点积', '%1.dot(%2)', ['Vec3(0, 0, 0)', 'Vec3(0, 0, 0)']],
    ['vectorCross', '叉积', '%1.cross(%2)', ['Vec3(0, 0, 0)', 'Vec3(0, 0, 0)']],
    ['vectorDistance', '向量距离', '%1.distanceTo(%2)', ['Vec3(0, 0, 0)', 'Vec3(0, 0, 0)']],
    ...['x', 'y', 'z'].map(axis => [`vector${axis.toUpperCase()}`, `${axis.toUpperCase()} 分量`, `%1.${axis}`, ['Vec3(0, 0, 0)']] as const)
  ] },
  { name: '列表', items: [
    ['listBuild', '构造列表', 'listOf(%1, %2)', ['0', '0']],
    ['listSize', '列表长度', '%1.size', ['listOf(0)']],
    ['listGet', '按索引取值', '%1.get(%2)', ['listOf(0)', '0']],
    ['listFirst', '取首项', '%1.first()', ['listOf(0)']],
    ['listLast', '取末项', '%1.last()', ['listOf(0)']],
    ['listEmpty', '列表为空', '%1.isEmpty()', ['listOf(0)']],
    ['listHas', '列表包含', '%1.contains(%2)', ['listOf(0)', '0']],
    ['listAppend', '追加元素', '%1.append(%2)', ['listOf(0)', '0']],
    ['listTake', '取前 N 项', '%1.take(%2)', ['listOf(0)', '1']]
  ] }
] as const;
const dataPresets = tickDataModules.flatMap(group => [...group.items]);
const findDataPreset = (kind: string) => dataPresets.find(item => item[0] === kind);
export const isTickDataNode = (kind: string) => kind === 'value' || kind === 'expression' || !!findDataPreset(kind);
export function tickDataTemplate(action: TickAction) {
  return action.expressions?.value ?? findDataPreset(action.kind)?.[2] ?? '0';
}
const slotKey = (slot: number) => `slot-${slot}`;
export const tickParameterSlotKey = (key: string, slot: number) => `${key}-slot-${slot}`;
export const tickParameterSlots = (action: TickAction, key: string) => scanTickPlaceholders(action.expressions?.[key] || '').slots;
export function seedTickDataNode(kind: string): Record<string, string> | undefined {
  const preset = findDataPreset(kind);
  return preset ? Object.fromEntries(preset[3].map((value, index) => [slotKey(index + 1), value]))
    : kind === 'expression' ? { value: '%1 + %2', 'slot-1': '0', 'slot-2': '0' } : undefined;
}
export interface TickVariable { name: string; type: string; mutable?: boolean; scope?: 'builtin' | 'local' }
type CompiledAction = TickAction & {
  type?: string; operandType?: string; compiledInputs?: Record<string, TickExpression>;
  owner?: string; localType?: string; builtin?: boolean;
};
export const tickComparisons = ['==', '!=', '<', '<=', '>', '>='];
export const TICK_ENTRY = 'entry';

function finite(value: unknown, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function inputValues(raw?: Record<string, string>) {
  const pairs = Object.entries(raw || {}).filter(([key, value]) =>
    (inputKeys.includes(key) || /^(?:[a-z]+-)?slot-[1-9]\d?$/.test(key)) && typeof value === 'string' && value.trim());
  return pairs.length ? Object.fromEntries(pairs) : undefined;
}

export function normalizeTickAction(value: unknown = {}): TickAction {
  const raw = value as Partial<TickAction> | null;
  const previousKind = String(raw?.kind || 'set');
  const legacyTarget = previousKind === 'emitterPosition' || previousKind === 'emitterMove' ? 'pos'
    : previousKind === 'emitterDelay' ? 'delay' : previousKind === 'emitterMaxTick' ? 'maxTick' : '';
  const kind = legacyTarget ? previousKind === 'emitterMove' ? 'add' : 'set' : previousKind;
  const migrateAngle = kind === 'composeRotate' && raw?.angleUnit !== 'rad';
  let expressions = inputValues(raw?.expressions);
  let inputs = inputValues(raw?.inputs);
  if (migrateAngle) {
    if (inputs?.angle) {
      // A connected angle takes precedence over the old text input.
      const { angle, ...otherInputs } = inputs;
      const discardAngleSlots = (fields?: Record<string, string>) => Object.fromEntries(
        Object.entries(fields || {}).filter(([key]) => !key.startsWith('angle-slot-')));
      inputs = { ...discardAngleSlots(otherInputs), 'angle-slot-1': angle };
      expressions = { ...discardAngleSlots(expressions), angle: 'degToRad(%1)' };
    } else {
      const angle = expressions?.angle || raw?.angleOperand;
      if (angle) expressions = { ...expressions, angle: `degToRad(${angle}${angle.includes('//') ? '\n' : ''})` };
    }
  }
  return {
    kind,
    target: legacyTarget || String(raw?.target || ''),
    amount: finite(raw?.amount, kind === 'scale' || kind === 'scaleBy' || kind === 'multiply' ? 1 : 0) * (migrateAngle ? Math.PI / 180 : 1),
    vector: { x: finite(raw?.vector?.x), y: finite(raw?.vector?.y), z: finite(raw?.vector?.z) },
    from: Math.min(2147483647, Math.max(0, Math.trunc(finite(raw?.from)))),
    until: Math.min(2147483647, Math.max(-1, Math.trunc(finite(raw?.until, -1)))),
    ...(raw?.id ? { id: String(raw.id), next: String(raw.next || ''), otherwise: String(raw.otherwise || ''), x: finite(raw.x), y: finite(raw.y) } : {}),
    ...(kind === 'branch' ? { comparison: String(raw?.comparison || '>=') } : {}),
    ...(raw?.operand ? { operand: String(raw.operand) } : {}),
    ...(kind === 'composeRotate' ? { angleUnit: 'rad' as const } : {}),
    ...(!migrateAngle && raw?.angleOperand ? { angleOperand: String(raw.angleOperand) } : {}),
    ...(typeof raw?.text === 'string' ? { text: raw.text } : {}),
    ...(expressions ? { expressions } : {}),
    ...(kind === 'expression' && raw?.expressions?.value === '' ? { expressions: { ...expressions, value: '' } } : {}),
    ...(inputs ? { inputs } : {}),
    ...(loopKinds.has(kind) ? { body: String(raw?.body || '') } : {}),
    ...(kind === 'value' || kind === 'local' ? { valueType: String(raw?.valueType || 'Double') } : {}),
    ...(kind === 'local' || kind === 'for' || kind === 'foreach' ? { localName: String(raw?.localName || '') } : {}),
    ...(raw?.positiveOnly || legacyTarget === 'delay' || legacyTarget === 'maxTick' ? { positiveOnly: true } : {}),
    ...(kind === 'kotlin' ? { source: String(raw?.source || '') } : {})
  };
}

export function normalizeTickActions(raw: unknown): TickAction[] {
  return Array.isArray(raw) ? raw.map(normalizeTickAction) : [];
}

export function asTickFlow(raw: unknown): TickAction[] {
  const actions = normalizeTickActions(raw);
  if (!actions.length) return [
    normalizeTickAction({ kind: TICK_ENTRY, id: TICK_ENTRY, x: 36, y: 28, next: 'end' }),
    normalizeTickAction({ kind: 'end', id: 'end', x: 36, y: 112 })
  ];
  if (actions[0]?.id === TICK_ENTRY && actions[0].kind === TICK_ENTRY) return actions;
  return [
    normalizeTickAction({ kind: TICK_ENTRY, id: TICK_ENTRY, x: 36, y: 28, next: actions.length ? 'step-1' : '' }),
    ...actions.map((action, index) => normalizeTickAction({
      ...action, id: `step-${index + 1}`, x: 36, y: 112 + index * 84,
      next: index + 1 < actions.length ? `step-${index + 2}` : ''
    }))
  ];
}

export function tickNodeOutputs(action: TickAction): string[] {
  if (isTickDataNode(action.kind) || transferKinds.has(action.kind)) return [];
  return [action.next || '', ...(action.kind === 'branch' ? [action.otherwise || '']
    : loopKinds.has(action.kind) ? [action.body || ''] : [])];
}

function baseInputPorts(action: TickAction, targetType?: string) {
  const port = (key: string, label: string, type?: string) => ({ key, label, type });
  if (isTickDataNode(action.kind) && action.kind !== 'value') {
    return scanTickPlaceholders(tickDataTemplate(action)).slots.map(slot =>
      port(slotKey(slot), action.kind === 'mathDegToRad' ? '角度 (°)' : `%${slot}`));
  }
  if (action.kind === 'branch' || action.kind === 'while') return [port('condition', '条件', 'Boolean')];
  if (action.kind === 'for') return [port('start', '起点', 'Int'), port('end', '终点（含）', 'Int'), port('step', '步长', 'Int')];
  if (action.kind === 'foreach') return [port('collection', '列表')];
  if (action.kind === 'local' || action.kind === 'value') return [port('value', action.kind === 'local' ? '初始值' : '值', action.valueType)];
  if (numericActions.has(action.kind)) return [port('value', '值', targetType)];
  if (action.kind === 'convert') return [port('value', '转换来源')];
  if (action.kind === 'composeReveal') return [port('value', '显示数量', 'Int')];
  if (action.kind === 'composeRotate') return [port('angle', '弧度 (rad)', 'Double')];
  if (action.kind === 'composeFace' || action.kind === 'composeFaceSpin') return [
    port('value', '朝向', 'RelativeLocation'), ...(action.kind === 'composeFaceSpin' ? [port('angle', '角度 (°)', 'Double')] : [])
  ];
  if (action.kind === 'translate' || action.kind === 'rotate') return [port('value', action.kind === 'rotate' ? '旋转 (°)' : '位移', 'Vec3')];
  if (action.kind === 'scale' || action.kind === 'scaleBy') return [port('value', '倍率', 'Double')];
  return [];
}

export function tickActionInputPorts(action: TickAction, targetType?: string): { key: string; label: string; type?: string; slotFor?: string; template?: boolean }[] {
  const ports = baseInputPorts(action, targetType);
  if (isTickDataNode(action.kind) && action.kind !== 'value') return ports;
  return ports.flatMap(port => {
    const slots = action.inputs?.[port.key] ? [] : tickParameterSlots(action, port.key);
    return [{ ...port, template: slots.length > 0 }, ...slots.map(slot => ({
      key: tickParameterSlotKey(port.key, slot), label: `${port.label} %${slot}`, slotFor: port.key
    }))];
  });
}

export function prependTickActions(raw: unknown, prefix: unknown[]): TickAction[] {
  const current = asTickFlow(raw);
  const used = new Set(current.map(action => action.id));
  const head = normalizeTickActions(prefix).map((action, index) => {
    let id = `display-${index + 1}`;
    while (used.has(id)) id += '-copy';
    used.add(id);
    return { ...action, id, x: 36, y: 112 + index * 84 };
  });
  if (!head.length) return current;
  return [
    { ...current[0], next: head[0].id },
    ...head.map((action, index) => ({ ...action, next: head[index + 1]?.id || current[0].next })),
    ...current.slice(1).map(action => ({ ...action, y: (action.y || 0) + 84 * head.length }))
  ];
}

export function tickSymbols(variables: TickVariable[] = []) {
  const seen = new Set<string>();
  return variables.filter(item => {
    const name = item?.name;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name || '') || seen.has(name) || kotlinKeywords.has(name)) return false;
    seen.add(name);
    return supportedType(item.type);
  });
}

export function tickVariableTargets(variables: TickVariable[] = []) {
  return tickSymbols(variables).filter(item => item.mutable !== false);
}

export function tickCanConvert(source: string, target: string) {
  return source === target || (vectorType(source) && vectorType(target))
    || (scalarType(source) && scalarType(target))
    || (source === 'String' && (scalarType(target) || target === 'Boolean'))
    || (target === 'String' && (scalarType(source) || source === 'Boolean'));
}

function mergeScopes(left: Map<string, TickVariable> | undefined, right: Map<string, TickVariable>) {
  if (!left) return new Map(right);
  return new Map([...left].filter(([name, item]) => right.get(name) === item));
}

function tickScope(variables: TickVariable[], emitter?: boolean) {
  const builtins: TickVariable[] = [{ name: 'tick', type: 'Int', mutable: false, scope: 'builtin' }];
  if (emitter) builtins.push(...[
    { name: 'pos', type: 'Vec3' }, { name: 'delay', type: 'Int' }, { name: 'maxTick', type: 'Int' }
  ].map(item => ({ ...item, scope: 'builtin' as const })));
  return new Map(tickSymbols([...builtins, ...variables]).map(item => [item.name, item]));
}

export function compileTickActions(raw: unknown, variables: TickVariable[] = [], allowTransform = false, allowComposition = false,
  context: { emitter?: boolean; sequenced?: boolean } = {}) {
  const base = tickScope(variables, context.emitter);
  const actions: CompiledAction[] = [];
  const errors: string[] = [];
  let source = normalizeTickActions(raw);
  if (source[0]?.kind !== TICK_ENTRY && source.some(action => loopKinds.has(action.kind) || transferKinds.has(action.kind) || action.kind === 'local')) {
    source = asTickFlow(source);
  }
  const graph = source[0]?.kind === TICK_ENTRY && source[0].id === TICK_ENTRY;
  const scopes: Record<string, TickVariable[]> = Object.create(null);
  const dataTypes: Record<string, string> = Object.create(null);
  for (const action of source) if (action.id) scopes[action.id] = [...base.values()];
  const byId = new Map(source.map(action => [action.id, action]));
  const owners = new Map<string, string>();
  const incoming = new Map<string, Map<string, TickVariable>>();
  const valueScopes = new Map<string, Map<string, TickVariable>>();
  const declared = new Set(base.keys());
  const ordered: TickAction[] = [];
  if (graph) {
    const active = new Set<string>();
    if (byId.size !== source.length || byId.has(undefined)) errors.push('积木 ID 无效或重复');
    const visit = (id: string, owner: string) => {
      if (active.has(id)) { errors.push('积木执行顺序不能形成环'); return; }
      if (!id) return;
      if (owners.has(id)) {
        if (owners.get(id) !== owner) errors.push('循环体不能直接连接到循环外部');
        return;
      }
      const action = byId.get(id);
      if (!action) { errors.push('积木存在失效连线'); return; }
      if (isTickDataNode(action.kind)) { errors.push('值块只能接到参数插槽'); return; }
      owners.set(id, owner);
      active.add(id);
      tickNodeOutputs(action).forEach((out, index) => visit(out, loopKinds.has(action.kind) && index === 1 ? id : owner));
      active.delete(id);
      ordered.push(action);
    };
    incoming.set(TICK_ENTRY, base);
    visit(TICK_ENTRY, '');
    ordered.reverse();
    if (!source[0].next || byId.get(source[0].next)?.kind === 'end') return { actions, errors, scopes, dataTypes };
  } else ordered.push(...source);

  const compiled = new Map<TickAction, CompiledAction>();
  ordered.forEach(action => {
    const index = source.indexOf(action);
    const scope = incoming.get(action.id || '') || base;
    if (action.id) scopes[action.id] = [...scope.values()];
    const symbols = new Map([...scope].map(([name, item]) => [name, item.type]));
    const { kind, target, amount, from, until } = action;
    const targetSymbol = scope.get(target);
    const type = kind === 'branch' ? symbols.get(target)
      : (numericActions.has(kind) || kind === 'convert') && targetSymbol?.mutable !== false ? targetSymbol?.type : undefined;
    const operandType = action.operand ? symbols.get(action.operand) : undefined;
    const owner = owners.get(action.id || '');
    const compiledInputs: Record<string, TickExpression> = {};
    const path = new Set<string>();
    let remainingInputs = 256;
    const sizes = new WeakMap<TickExpression, number>();
    function checkInputSize(expression: TickExpression): number {
      const cached = sizes.get(expression);
      if (cached !== undefined) return cached;
      const size = 1 + expression.args.reduce((total, child) => total + checkInputSize(child), 0);
      if (size > 2048) throw new Error('参数表达式展开后过长');
      sizes.set(expression, size);
      return size;
    }
    const compileInput = (node: TickAction, key: string, expected?: string, fallback?: string): TickExpression | undefined => {
      if (--remainingInputs < 0 || path.size > 64) throw new Error('参数连线过于复杂');
      const link = node.inputs?.[key];
      if (!link) {
        const text = node.expressions?.[key] || fallback;
        if (!text) return undefined;
        const allowSlots = inputKeys.includes(key);
        const resolved = new Map<number, TickExpression>();
        const expression = compileTickExpression(text, symbols, expected, allowSlots ? slot => {
          const hit = resolved.get(slot);
          if (hit) return hit;
          const value = compileInput(node, tickParameterSlotKey(key, slot));
          if (!value) throw new Error(`输入 %${slot} 未连接`);
          resolved.set(slot, value);
          return value;
        } : undefined);
        checkInputSize(expression);
        return expression;
      }
      const input = byId.get(link);
      if (!input || !isTickDataNode(input.kind)) throw new Error('参数必须连接到值块');
      if (path.has(link)) throw new Error('参数连线不能形成环');
      valueScopes.set(link, mergeScopes(valueScopes.get(link), scope));
      path.add(link);
      let result: TickExpression | undefined;
      if (input.kind === 'value') {
        if (!input.valueType || !supportedType(input.valueType)) throw new Error('值块类型无效');
        result = compileInput(input, 'value', input.valueType);
      } else {
        const defaults = seedTickDataNode(input.kind);
        const slots = new Map<number, TickExpression>();
        result = compileTickExpression(tickDataTemplate(input), new Map(), undefined, slot => {
          const hit = slots.get(slot);
          if (hit) return hit;
          const key = slotKey(slot);
          const expression = compileInput(input, key, undefined, defaults?.[key]);
          if (!expression) throw new Error(`输入 %${slot} 未连接`);
          slots.set(slot, expression);
          return expression;
        });
      }
      path.delete(link);
      if (!result) throw new Error('值块缺少表达式');
      checkInputSize(result);
      dataTypes[link] = result.type;
      return fitTickExpression(result, expected);
    };
    for (const port of baseInputPorts(action, type)) {
      const fallback = kind === 'for' ? (port.key === 'start' ? '0' : port.key === 'step' ? '1' : undefined) : undefined;
      try {
        const expression = compileInput(action, port.key, port.type, fallback);
        if (expression) compiledInputs[port.key] = expression;
      } catch (failure) {
        errors.push(`doTick #${index + 1} ${port.label}：${(failure as Error).message}`);
      }
    }
    let localType: string | undefined;
    let error = '';
    if (kind === TICK_ENTRY && index === 0 && graph) { /* Entry only dispatches. */ }
    else if (kind === 'branch' && graph) {
      if (compiledInputs.condition) { /* Boolean input validated above. */ }
      else if ((target && !scalarType(type)) || !tickComparisons.includes(action.comparison || '')) error = '条件无效';
      else if (action.operand && operandType !== (type || 'Int')) error = '比较值类型必须一致';
      else if (!action.operand && (!target || type === 'Int') && (!Number.isInteger(amount) || amount < -2147483648 || amount > 2147483647)) error = '条件需要有效的 Int 值';
      else if (!action.operand && type === 'Float' && !Number.isFinite(Math.fround(amount))) error = '超出 Float 范围';
    } else if (kind === 'local') {
      localType = action.valueType;
      if (!localType || !supportedType(localType) || !compiledInputs.value) error = '临时变量需要类型和初始值';
    } else if (kind === 'for') {
      localType = 'Int';
      if (!compiledInputs.start || !compiledInputs.end || !compiledInputs.step) error = 'for 需要整数起点、终点和步长';
    } else if (kind === 'foreach') {
      localType = listElement(compiledInputs.collection?.type);
      if (!localType) error = 'foreach 需要 List';
    } else if (kind === 'while') {
      if (!compiledInputs.condition) error = 'while 需要布尔条件';
    } else if (transferKinds.has(kind)) {
      if (kind !== 'end' && !owner) error = 'break / continue 只能用于循环体内';
    } else if (until !== -1 && until < from) error = '结束 Tick 不能小于开始 Tick';
    else if (kind === 'kotlin' && graph) { /* Retained in old files, but never executed or emitted. */ }
    else if (kind === 'convert') {
      const sourceType = compiledInputs.value?.type || operandType;
      if (!type || !sourceType || !tickCanConvert(sourceType, type)) error = '请选择可转换的来源和目标变量';
    } else if (numericActions.has(kind)) {
      if (!type) error = `变量不可写或类型不支持：${target || '未选择'}`;
      else if (kind !== 'set' && !scalarType(type) && !vectorType(type)) error = '此运算需要数字或向量';
      else if (compiledInputs.value) { /* Parameter validated against the destination. */ }
      else if (listElement(type) && !action.operand) error = '列表需要值表达式';
      else if (action.operand && (!operandType || (operandType !== type && !(targetSymbol?.scope === 'builtin' && vectorType(operandType) && vectorType(type))))) error = '操作数类型必须一致；请先转换';
      else if (!action.operand && type === 'Int' && (!Number.isInteger(amount) || amount < -2147483648 || amount > 2147483647)) error = '需要有效的 Int 值';
      else if (!action.operand && type === 'Float' && !Number.isFinite(Math.fround(amount))) error = '超出 Float 范围';
    } else if (['composeRotate', 'composeFace', 'composeFaceSpin'].includes(kind) && allowComposition) {
      if (kind !== 'composeRotate' && !compiledInputs.value && (action.operand ? !vectorType(operandType) : !Object.values(action.vector).some(Boolean))) {
        error = '朝向必须是非零向量';
      } else if (kind !== 'composeFace' && !compiledInputs.angle && action.angleOperand && !scalarType(symbols.get(action.angleOperand))) {
        error = '旋转角度需要数字';
      }
    }
    else if (kind === 'composeReveal' && allowComposition && context.sequenced) {
      if (!compiledInputs.value && (action.operand ? operandType !== 'Int' : !Number.isSafeInteger(amount) || amount < 1 || amount > 2147483647)) error = '显示数量必须是正整数';
    }
    else if (!allowTransform || !transformActions.has(kind)) error = '当前项目不支持此动作';
    else if ((kind === 'scale' || kind === 'scaleBy') && !compiledInputs.value && amount <= 0) error = '缩放必须大于零';
    let declaredHere: TickVariable | undefined;
    if (localType) {
      const name = action.localName || '';
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || kotlinKeywords.has(name) || name.startsWith('__') || declared.has(name)) {
        error ||= '临时变量名称无效或重复';
      } else {
        declared.add(name);
        declaredHere = { name, type: localType, mutable: kind === 'local', scope: 'local' };
      }
    }
    if (error) errors.push(`doTick #${index + 1}：${error}`);
    else compiled.set(action, {
      ...action, type, operandType, owner, localType, builtin: targetSymbol?.scope === 'builtin', compiledInputs
    });
    tickNodeOutputs(action).forEach((id, output) => {
      if (!id) return;
      const nextScope = new Map(scope);
      if (declaredHere && (kind === 'local' || output === 1)) nextScope.set(declaredHere.name, declaredHere);
      incoming.set(id, mergeScopes(incoming.get(id), nextScope));
    });
  });
  for (const action of source) {
    const item = compiled.get(action);
    if (item) actions.push(item);
  }
  for (const [id, scope] of valueScopes) scopes[id] = [...scope.values()];
  return { actions, errors: [...new Set(errors)], scopes, dataTypes };
}

function compare(left: number, right: number, operator?: string) {
  if (operator === '==') return left === right;
  if (operator === '!=') return left !== right;
  if (operator === '<') return left < right;
  if (operator === '<=') return left <= right;
  if (operator === '>') return left > right;
  return left >= right;
}

function kotlinNumberCast(type?: string) {
  return type === 'Int' ? (value: number) => value | 0 : type === 'Float' ? Math.fround : Number;
}

export function readTickVector(value: unknown) {
  if (value && typeof value === 'object') {
    const { x, y, z } = value as TickAction['vector'];
    return { x: Number(x), y: Number(y), z: Number(z) };
  }
  const match = String(value).match(/\(([^()]*)\)/);
  const [x, y, z] = (match?.[1] || '0,0,0').split(',').map(part => Number(part.trim().replace(/[fF]$/, '')));
  return { x, y, z };
}

function arithmetic(kind: string, lhs: number, rhs: number) {
  if (kind === 'add') return lhs + rhs;
  if (kind === 'subtract') return lhs - rhs;
  if (kind === 'multiply') return lhs * rhs;
  if (kind === 'divide') return rhs === 0 ? lhs : lhs / rhs;
  if (kind === 'modulo') return rhs === 0 ? lhs : lhs % rhs;
  return rhs;
}

function convertValue(value: unknown, source: string, target: string, previous: unknown) {
  if (source === target) return value;
  if (vectorType(target)) {
    const { x, y, z } = readTickVector(value);
    const cast = target === 'Vector3f' ? Math.fround : Number;
    return { x: cast(x), y: cast(y), z: cast(z) };
  }
  if (target === 'String') {
    const n = Number(value);
    return scalarType(source) && source !== 'Int' && Number.isInteger(n) && Math.abs(n) < 1e7 ? `${n}.0` : String(value);
  }
  const text = String(value).trim();
  if (target === 'Boolean') return text === 'true' ? true : text === 'false' ? false : previous;
  const n = Number(value);
  if (source === 'String' && (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)
      || (target === 'Int' && (!/^[+-]?\d+$/.test(text) || n < -2147483648 || n > 2147483647)))) return previous;
  if (!Number.isFinite(n) || (target === 'Float' && !Number.isFinite(Math.fround(n)))) return previous;
  return target === 'Int' ? Math.min(2147483647, Math.max(-2147483648, Math.trunc(n))) : kotlinNumberCast(target)(n);
}

export function runTickActions(actions: CompiledAction[], tick: number, variables: Record<string, unknown>, transform?: (action: TickAction) => void,
  constants: Record<string, unknown> = {},
  builtins?: { read: (name: string) => unknown; write: (name: string, value: unknown) => void }) {
  const locals = new Map<string, unknown>();
  const read = (name: string) => name === 'tick' ? tick : locals.has(name) ? locals.get(name)
    : builtins && ['pos', 'delay', 'maxTick'].includes(name) ? builtins.read(name)
    : Object.hasOwn(variables, name) ? variables[name] : Object.hasOwn(constants, name) ? constants[name] : undefined;
  const input = (action: CompiledAction, key: string) => {
    const expression = action.compiledInputs?.[key];
    return expression ? evaluateTickExpression(expression, read) : undefined;
  };
  const write = (action: CompiledAction, value: unknown) => {
    if (action.builtin && builtins) builtins.write(action.target, value);
    else if (locals.has(action.target)) locals.set(action.target, value);
    else variables[action.target] = value;
  };
  function execute(action: CompiledAction) {
    const { kind, target, type, amount, from, until, operand, operandType } = action;
    if (kind === 'local') {
      locals.set(action.localName!, input(action, 'value'));
      return;
    }
    if (kind === 'kotlin' || tick < from || (until !== -1 && tick > until)) return;
    const supplied = input(action, 'value');
    const angle = input(action, 'angle');
    if (!type) {
      const resolved = supplied !== undefined ? typeof supplied === 'number'
        ? { ...action, amount: supplied } : { ...action, vector: readTickVector(supplied) }
        : !operand ? action : vectorType(operandType)
          ? { ...action, vector: readTickVector(read(operand)) } : { ...action, amount: Number(read(operand)) };
      const rotated = angle ?? (action.angleOperand ? read(action.angleOperand) : undefined);
      transform?.(rotated !== undefined ? { ...resolved, amount: Number(rotated) } : resolved);
      return;
    }
    if (kind === 'convert') {
      write(action, convertValue(supplied ?? read(operand!), action.compiledInputs?.value?.type || operandType!, type, read(target)));
      return;
    }
    if (vectorType(type)) {
      const lhs = readTickVector(read(target));
      const rhs = supplied !== undefined ? readTickVector(supplied) : operand ? readTickVector(read(operand)) : action.vector;
      const cast = type === 'Vector3f' ? Math.fround : Number;
      write(action, {
        x: cast(arithmetic(kind, cast(lhs.x), cast(rhs.x))),
        y: cast(arithmetic(kind, cast(lhs.y), cast(rhs.y))),
        z: cast(arithmetic(kind, cast(lhs.z), cast(rhs.z)))
      });
      return;
    }
    if (!scalarType(type)) {
      write(action, supplied ?? (operand ? read(operand) : type === 'Boolean' ? action.text === 'true' : action.text || ''));
      return;
    }
    const cast = kotlinNumberCast(type);
    const rhs = cast(Number(supplied ?? (operand ? read(operand) : amount)));
    const lhs = cast(Number(read(target)));
    if (!action.positiveOnly || rhs > 0) {
      write(action, kind === 'multiply' && type === 'Int' ? Math.imul(lhs, rhs) : cast(arithmetic(kind, lhs, rhs)));
    }
  }
  if (actions[0]?.kind !== TICK_ENTRY) {
    actions.forEach(execute);
    return;
  }
  const byId = new Map(actions.map(action => [action.id, action]));
  let budget = MAX_TICK_FLOW_STEPS;
  const step = () => --budget >= 0;
  function loop(action: CompiledAction) {
    const runBody = () => runRegion(action.body);
    if (action.kind === 'while') {
      while (budget > 0 && input(action, 'condition') === true && step()) {
        const signal = runBody();
        if (signal === 'end') return signal;
        if (signal === 'break') break;
      }
    } else if (action.kind === 'for') {
      const start = Number(input(action, 'start'));
      const end = Number(input(action, 'end'));
      const stride = Math.max(1, Number(input(action, 'step')));
      for (let index = start; index <= end && step(); index += stride) {
        locals.set(action.localName!, index);
        const signal = runBody();
        if (signal === 'end') return signal;
        if (signal === 'break') break;
      }
    } else {
      const collection = input(action, 'collection');
      for (const value of Array.isArray(collection) ? collection : []) {
        if (!step()) break;
        locals.set(action.localName!, value);
        const signal = runBody();
        if (signal === 'end') return signal;
        if (signal === 'break') break;
      }
    }
    if (action.localName) locals.delete(action.localName);
  }
  function runRegion(first?: string): 'break' | 'continue' | 'end' | undefined {
    let next = first;
    while (next && step()) {
      const action = byId.get(next);
      if (!action) break;
      next = action.next;
      if (action.kind === 'end' || action.kind === 'break' || action.kind === 'continue') return action.kind;
      if (action.kind === 'branch') {
        let condition = input(action, 'condition');
        if (condition === undefined) {
          const cast = kotlinNumberCast(action.target ? action.type : 'Int');
          const lhs = action.target ? Number(read(action.target)) : tick;
          const rhs = action.operand ? Number(read(action.operand)) : action.amount;
          condition = compare(cast(lhs), cast(rhs), action.comparison);
        }
        if (!condition) next = action.otherwise;
      } else if (loopKinds.has(action.kind)) {
        if (loop(action) === 'end') return 'end';
      } else execute(action);
    }
  }
  runRegion(actions[0].next);
}

export function tickDouble(value: number) {
  const text = String(value);
  return /[.e]/i.test(text) ? text : `${text}.0`;
}

export function emitTickVector(action: TickAction, constructor: string, operand?: string) {
  const axis = ['x', 'y', 'z'] as const;
  const args = axis.map(key => operand
    ? `${operand}.${key}.${constructor === 'Vector3f' ? 'toFloat' : 'toDouble'}()`
    : constructor === 'Vector3f' ? `${tickDouble(Math.fround(action.vector[key]))}F` : tickDouble(action.vector[key]));
  return `${constructor}(${args.join(', ')})`;
}

export function tickActionsReadTick(actions: CompiledAction[]) {
  const readsTick = (value: TickExpression): boolean =>
    (value.kind === 'variable' && value.name === 'tick') || value.args.some(readsTick);
  return actions.some(action => action.from > 0 || action.until !== -1 || action.operand === 'tick'
    || action.angleOperand === 'tick' || (action.kind === 'branch' && !action.compiledInputs?.condition && !action.target)
    || Object.values(action.compiledInputs || {}).some(readsTick));
}

export function emitTickActions(
  actions: CompiledAction[], tick: string, targetReference: (name: string) => string,
  transformStatement?: (action: TickAction, operand?: string, inputs?: Record<string, string>) => string,
  afterWrite?: (action: TickAction) => string, vec3Type = 'Vec3'
) {
  const literal = (amount: number, type?: string) => type === 'Int' ? String(amount)
    : type === 'Float' ? `${tickDouble(Math.fround(amount))}F` : tickDouble(amount);
  const straightLine = actions[0]?.kind === TICK_ENTRY
    && !actions.some(action => action.kind === 'branch' || loopKinds.has(action.kind));
  const reservedLocals = new Set([tick, 'kotlin', 'Math']);
  const locals = new Map(actions.flatMap((action, i) =>
    action.localName && action.localType
      ? [[action.localName, straightLine
        ? (reservedLocals.has(action.localName) ? `__tickLocal${i}` : action.localName)
        : `visualLocal${i}`] as const] : []));
  const reference = (name: string) => name === 'tick' ? tick : locals.get(name) || targetReference(name);
  const input = (action: CompiledAction, key: string) => {
    const expression = action.compiledInputs?.[key];
    return expression && emitTickExpression(expression, reference, vec3Type);
  };
  const typeName = (type: string): string => type === 'Vec3' ? vec3Type
    : listElement(type) ? `List<${typeName(listElement(type)!)}>` : type;
  const defaultValue = (type: string) => scalarType(type) ? literal(0, type)
    : vectorType(type) ? emitTickVector(normalizeTickAction(), typeName(type))
      : listElement(type) ? 'emptyList()' : type === 'Boolean' ? 'false' : '""';
  const emitAction = (action: CompiledAction) => {
    const { kind, target, type, amount, from, until } = action;
    if (kind === 'kotlin') return [];
    if (kind === 'local') return [
      `${straightLine ? `var ${reference(action.localName!)}: ${typeName(action.localType!)}`
        : reference(action.localName!)} = ${input(action, 'value')}`
    ];
    const operand = action.operand ? reference(action.operand) : undefined;
    const supplied = input(action, 'value');
    let statement: string;
    if (type) {
      const lhs = reference(target);
      const op = operators[kind];
      const zeroGuard = op === '/' || op === '%';
      const ctor = type === 'Vec3' ? vec3Type : type;
      const after = afterWrite?.(action);
      if (kind === 'convert') {
        const source = supplied === undefined ? operand : `(${supplied})`;
        const sourceType = action.compiledInputs?.value?.type || action.operandType;
        const value = sourceType === type ? source
          : vectorType(type) ? emitTickVector(action, ctor, source)
          : sourceType === 'String'
            ? `${source}.trim().to${type}${type === 'Boolean' ? 'Strict' : ''}OrNull()${type === 'Float' || type === 'Double' ? '?.takeIf { it.isFinite() }' : ''} ?: ${lhs}`
            : `${source}.to${type}()`;
        statement = `${lhs} = ${value}`;
      } else if (vectorType(type)) {
        const value = supplied ?? emitTickVector(action, ctor, operand);
        if (kind === 'set') statement = `${lhs} = ${value}`;
        else {
          const zero = literal(0, type === 'Vector3f' ? 'Float' : 'Double');
          const args = ['x', 'y', 'z'].map(axis => {
            const right = `__tickOperand.${axis}`;
            return `${zeroGuard ? `if (${right} == ${zero}) ${lhs}.${axis} else ` : ''}${lhs}.${axis} ${op} ${right}`;
          });
          statement = `run {\n    val __tickOperand = ${value}\n    ${lhs} = ${ctor}(${args.join(', ')})\n}`;
        }
      } else {
        const rhs = supplied ?? operand ?? (type === 'String' ? JSON.stringify(action.text || '').replace(/\$/g, '\\$').replace(/\\f/g, '\\u000c')
          : type === 'Boolean' ? String(action.text === 'true') : literal(amount, type));
        const assignment = `${lhs} ${kind === 'set' ? '=' : `${op}=`} ${rhs}`;
        statement = action.positiveOnly ? `if ((${rhs}) > 0) { ${assignment} }`
          : zeroGuard ? `if (${rhs} != ${literal(0, type)}) { ${assignment} }` : assignment;
      }
      if (after) statement += `\n${after}`;
    } else {
      if (!transformStatement) throw new Error('Missing Kotlin transform emitter');
      const angle = input(action, 'angle') ?? (action.angleOperand ? reference(action.angleOperand) : undefined);
      statement = transformStatement(action, operand, {
        ...(supplied === undefined ? {} : { value: supplied }),
        ...(angle === undefined ? {} : { angle })
      });
    }
    const conditions = [from > 0 && `${tick} >= ${from}`, until !== -1 && `${tick} <= ${until}`].filter(Boolean);
    if (conditions.length && !statement.includes('\n')) return [`if (${conditions.join(' && ')}) { ${statement} }`];
    return conditions.length ? [`if (${conditions.join(' && ')}) {`, ...statement.split('\n').map(line => `    ${line}`), '}'] : statement.split('\n');
  };
  const branchCondition = (action: CompiledAction) => {
    const lhs = action.target ? reference(action.target) : tick;
    const rhs = action.operand ? reference(action.operand) : literal(action.amount, action.target ? action.type : 'Int');
    const expression = action.compiledInputs?.condition;
    const code = input(action, 'condition');
    return code && expression?.kind === 'binary' && code.startsWith('(') ? code.slice(1, -1)
      : code ?? `${lhs} ${action.comparison} ${rhs}`;
  };
  if (actions[0]?.kind !== TICK_ENTRY) return actions.flatMap(emitAction);
  if (straightLine) {
    const byId = new Map(actions.map(action => [action.id, action]));
    const lines: string[] = [];
    for (let action = byId.get(actions[0].next); action && action.kind !== 'end'; action = byId.get(action.next)) {
      lines.push(...emitAction(action));
    }
    return lines;
  }

  const index = new Map(actions.map((action, i) => [action.id, i]));
  const jump = (id?: string) => index.get(id) ?? -1;
  const bounded = actions.some(action => loopKinds.has(action.kind));
  const rootLabel = actions.some(action => action.kind === 'end') ? 'visualFlow@ ' : '';
  const indent = (lines: string[], spaces: number) => lines.map(line => `${' '.repeat(spaces)}${line}`);
  function emitRegion(start: string | undefined, owner = ''): string[] {
    if (!start) return [];
    const state = owner ? `visualFlowNode${jump(owner)}` : 'visualFlowNode';
    const lines = [
      `var ${state} = ${jump(start)}`,
      `${owner ? '' : rootLabel}while (${state} >= 0${bounded ? ' && visualFlowBudget-- > 0' : ''}) {`,
      `    when (${state}) {`
    ];
    actions.forEach((action, i) => {
      if (i === 0 || (action.owner || '') !== owner) return;
      lines.push(`        ${i} -> {`);
      if (action.kind === 'end') lines.push('            break@visualFlow');
      else if (action.kind === 'break' || action.kind === 'continue') lines.push(`            ${action.kind}@visualLoop${jump(owner)}`);
      else if (action.kind === 'branch') {
        lines.push(`            ${state} = if (${branchCondition(action)}) ${jump(action.next)} else ${jump(action.otherwise)}`);
      } else {
        lines.push(`            ${state} = ${jump(action.next)}`);
        if (loopKinds.has(action.kind)) {
          const local = reference(action.localName || '');
          const loop = `visualLoop${i}`;
          const header = action.kind === 'while' ? `while (visualFlowBudget > 0 && (${input(action, 'condition')}))`
            : action.kind === 'for' ? `for (${local} in (${input(action, 'start')})..(${input(action, 'end')}) step (${input(action, 'step')}).coerceAtLeast(1))`
              : `for (${local} in ${input(action, 'collection')})`;
          lines.push(`            ${loop}@ ${header} {`);
          lines.push(`                if (visualFlowBudget-- <= 0) break@${loop}`);
          lines.push(...indent(emitRegion(action.body, action.id), 16));
          lines.push('            }');
        } else lines.push(...indent(emitAction(action), 12));
      }
      lines.push('        }');
    });
    lines.push('        else -> break', '    }', '}');
    return lines;
  }
  const lines = actions.flatMap(action => {
    if (action.kind === 'local' && action.localType) {
      return [`var ${reference(action.localName!)}: ${typeName(action.localType)} = ${defaultValue(action.localType)}`];
    }
    return [];
  });
  if (!bounded) {
    const structured = emitAcyclicTickFlow(actions, emitAction, branchCondition);
    if (structured) return [...lines, ...structured];
  }
  if (bounded) lines.push(`var visualFlowBudget = ${MAX_TICK_FLOW_STEPS}`);
  lines.push(...emitRegion(actions[0].next));
  return lines;
}

// 编辑和导出都按两条路径必经的最近节点划分分支，不依赖文件顺序或画布坐标。
export function tickFlowJoins(entry: string, successors: (id: string) => string[] | undefined) {
  const exit = '';
  const joins = new Map<string, { parent: string; depth: number }>([[exit, { parent: exit, depth: 0 }]]);
  const visiting = new Set<string>();
  function commonJoin(left: string, right: string) {
    while (left !== right) {
      const l = joins.get(left)!;
      const r = joins.get(right)!;
      if (l.depth >= r.depth) left = l.parent;
      if (r.depth >= l.depth) right = r.parent;
    }
    return left;
  }
  function findJoins(id: string): boolean {
    if (joins.has(id)) return true;
    const outputs = successors(id);
    if (!outputs || visiting.has(id)) return false;
    visiting.add(id);
    const [left, right] = outputs;
    if (!findJoins(left) || (right !== undefined && !findJoins(right))) return false;
    const parent = right === undefined ? left : commonJoin(left, right);
    joins.set(id, { parent, depth: joins.get(parent)!.depth + 1 });
    visiting.delete(id);
    return true;
  }
  return findJoins(entry) ? joins : null;
}

function emitAcyclicTickFlow(
  actions: CompiledAction[], emitAction: (action: CompiledAction) => string[], condition: (action: CompiledAction) => string
): string[] | null {
  const byId = new Map(actions.map(action => [action.id, action]));
  const exit = '';
  const start = (id?: string) => byId.get(id)?.kind === 'end' ? exit : id || exit;
  const successors = (action: CompiledAction) => [start(action.next), ...(action.kind === 'branch' ? [start(action.otherwise)] : [])];
  const entry = start(actions[0].next);
  const joins = tickFlowJoins(entry, id => {
    const action = byId.get(id);
    return action && !transferKinds.has(action.kind) ? successors(action) : undefined;
  });
  if (!joins) return null;
  const emitted = new Set<string>();
  const lines: string[] = [];
  function render(first: string, stop: string, indent: string): boolean {
    for (let id = first; id !== stop;) {
      const action = byId.get(id);
      if (!id || !action || emitted.has(id)) return false;
      emitted.add(id);
      const [left, right] = successors(action);
      if (right === undefined) {
        for (const line of emitAction(action)) lines.push(indent + line);
        id = left;
        continue;
      }
      const join = joins!.get(id)!.parent;
      lines.push(`${indent}if (${condition(action)}) {`);
      if (!render(left, join, `${indent}    `)) return false;
      if (right !== join) {
        lines.push(`${indent}} else {`);
        if (!render(right, join, `${indent}    `)) return false;
      }
      lines.push(`${indent}}`);
      id = join;
    }
    return true;
  }
  return render(entry, exit, '') ? lines : null;
}
