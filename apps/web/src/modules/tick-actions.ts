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
const inputKeys = ['value', 'angle', 'condition', 'start', 'end', 'step', 'collection'];
const MAX_TICK_FLOW_STEPS = 4096;
const kotlinKeywords = new Set('as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(' '));

export interface TickAction {
  kind: string; target: string; amount: number; vector: { x: number; y: number; z: number }; from: number; until: number;
  id?: string; next?: string; otherwise?: string; x?: number; y?: number;
  comparison?: string; source?: string; operand?: string; angleOperand?: string; text?: string;
  expressions?: Record<string, string>; inputs?: Record<string, string>; body?: string; valueType?: string; localName?: string;
  positiveOnly?: boolean;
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
  const pairs = inputKeys.flatMap(key => typeof raw?.[key] === 'string' && raw[key].trim() ? [[key, raw[key]]] : []);
  return pairs.length ? Object.fromEntries(pairs) : undefined;
}

export function normalizeTickAction(value: unknown = {}): TickAction {
  const raw = value as Partial<TickAction> | null;
  const previousKind = String(raw?.kind || 'set');
  const legacyTarget = previousKind === 'emitterPosition' || previousKind === 'emitterMove' ? 'pos'
    : previousKind === 'emitterDelay' ? 'delay' : previousKind === 'emitterMaxTick' ? 'maxTick' : '';
  const kind = legacyTarget ? previousKind === 'emitterMove' ? 'add' : 'set' : previousKind;
  return {
    kind,
    target: legacyTarget || String(raw?.target || ''),
    amount: finite(raw?.amount, kind === 'scale' || kind === 'scaleBy' || kind === 'multiply' ? 1 : 0),
    vector: { x: finite(raw?.vector?.x), y: finite(raw?.vector?.y), z: finite(raw?.vector?.z) },
    from: Math.min(2147483647, Math.max(0, Math.trunc(finite(raw?.from)))),
    until: Math.min(2147483647, Math.max(-1, Math.trunc(finite(raw?.until, -1)))),
    ...(raw?.id ? { id: String(raw.id), next: String(raw.next || ''), otherwise: String(raw.otherwise || ''), x: finite(raw.x), y: finite(raw.y) } : {}),
    ...(kind === 'branch' ? { comparison: String(raw?.comparison || '>=') } : {}),
    ...(raw?.operand ? { operand: String(raw.operand) } : {}),
    ...(raw?.angleOperand ? { angleOperand: String(raw.angleOperand) } : {}),
    ...(typeof raw?.text === 'string' ? { text: raw.text } : {}),
    ...(inputValues(raw?.expressions) ? { expressions: inputValues(raw?.expressions) } : {}),
    ...(inputValues(raw?.inputs) ? { inputs: inputValues(raw?.inputs) } : {}),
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
  if (action.kind === 'value' || transferKinds.has(action.kind)) return [];
  return [action.next || '', ...(action.kind === 'branch' ? [action.otherwise || '']
    : loopKinds.has(action.kind) ? [action.body || ''] : [])];
}

export function tickActionInputPorts(action: TickAction, targetType?: string) {
  const port = (key: string, label: string, type?: string) => ({ key, label, type });
  if (action.kind === 'branch' || action.kind === 'while') return [port('condition', '条件', 'Boolean')];
  if (action.kind === 'for') return [port('start', '起点', 'Int'), port('end', '终点（含）', 'Int'), port('step', '步长', 'Int')];
  if (action.kind === 'foreach') return [port('collection', '列表')];
  if (action.kind === 'local' || action.kind === 'value') return [port('value', action.kind === 'local' ? '初始值' : '值', action.valueType)];
  if (numericActions.has(action.kind)) return [port('value', '值', targetType)];
  if (action.kind === 'convert') return []; // Explicit source and destination types are selected separately.
  if (action.kind === 'composeReveal') return [port('value', '显示数量', 'Int')];
  if (action.kind === 'composeRotate') return [port('angle', '角度 (°)', 'Double')];
  if (action.kind === 'composeFace' || action.kind === 'composeFaceSpin') return [
    port('value', '朝向', 'RelativeLocation'), ...(action.kind === 'composeFaceSpin' ? [port('angle', '角度 (°)', 'Double')] : [])
  ];
  if (action.kind === 'translate' || action.kind === 'rotate') return [port('value', action.kind === 'rotate' ? '旋转 (°)' : '位移', 'Vec3')];
  if (action.kind === 'scale' || action.kind === 'scaleBy') return [port('value', '倍率', 'Double')];
  return [];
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
  for (const action of source) if (action.id) scopes[action.id] = [...base.values()];
  const byId = new Map(source.map(action => [action.id, action]));
  const owners = new Map<string, string>();
  const incoming = new Map<string, Map<string, TickVariable>>();
  const valueScopes = new Map<string, Map<string, TickVariable>>();
  const declared = new Set(base.keys());
  const ordered: TickAction[] = [];
  if (graph) {
    const active = new Set<string>();
    if (byId.size !== source.length || byId.has(undefined)) errors.push('流程图节点 ID 无效或重复');
    const visit = (id: string, owner: string) => {
      if (active.has(id)) { errors.push('流程图连线不能形成环'); return; }
      if (!id) return;
      if (owners.has(id)) {
        if (owners.get(id) !== owner) errors.push('循环体不能直接连接到循环外部');
        return;
      }
      const action = byId.get(id);
      if (!action) { errors.push('流程图存在失效连线'); return; }
      if (action.kind === 'value') { errors.push('值块只能接到参数插槽'); return; }
      owners.set(id, owner);
      active.add(id);
      tickNodeOutputs(action).forEach((out, index) => visit(out, loopKinds.has(action.kind) && index === 1 ? id : owner));
      active.delete(id);
      ordered.push(action);
    };
    incoming.set(TICK_ENTRY, base);
    visit(TICK_ENTRY, '');
    ordered.reverse();
    if (!source[0].next) return { actions, errors, scopes };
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
    const compileInput = (node: TickAction, key: string, expected?: string, fallback?: string): TickExpression | undefined => {
      const link = node.inputs?.[key];
      if (!link) {
        const text = node.expressions?.[key] || fallback;
        return text ? compileTickExpression(text, symbols, expected) : undefined;
      }
      const input = byId.get(link);
      if (!input || input.kind !== 'value') throw new Error('参数必须连接到值块');
      if (path.has(link)) throw new Error('参数连线不能形成环');
      valueScopes.set(link, mergeScopes(valueScopes.get(link), scope));
      if (!input.valueType || !supportedType(input.valueType)) throw new Error('值块类型无效');
      if (expected && expected !== input.valueType) throw new Error(`参数需要 ${expected}，当前连接为 ${input.valueType}`);
      path.add(link);
      const result = compileInput(input, 'value', input.valueType);
      path.delete(link);
      if (!result) throw new Error('值块缺少表达式');
      return result;
    };
    for (const port of tickActionInputPorts(action, type)) {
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
      if (!type || !operandType || !tickCanConvert(operandType, type)) error = '请选择可转换的来源和目标变量';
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
  return { actions, errors: [...new Set(errors)], scopes };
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
  const expressionRead = (name: string) => {
    const value = read(name);
    return typeof value === 'string' && /^(?:Vec3d?|RelativeLocation|Vector3f)\s*\(/.test(value) ? readTickVector(value) : value;
  };
  const input = (action: CompiledAction, key: string) => {
    const expression = action.compiledInputs?.[key];
    return expression ? evaluateTickExpression(expression, expressionRead) : undefined;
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
      write(action, convertValue(read(operand!), operandType!, type, read(target)));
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
        const condition = input(action, 'condition');
        const cast = kotlinNumberCast(action.target ? action.type : 'Int');
        const lhs = action.target ? Number(read(action.target)) : tick;
        const rhs = action.operand ? Number(read(action.operand)) : action.amount;
        if (!(condition ?? compare(cast(lhs), cast(rhs), action.comparison))) next = action.otherwise;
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

export function emitTickActions(
  actions: CompiledAction[], tick: string, targetReference: (name: string) => string,
  transformStatement?: (action: TickAction, operand?: string, inputs?: Record<string, string>) => string,
  afterWrite?: (action: TickAction) => string, vec3Type = 'Vec3'
) {
  const literal = (amount: number, type?: string) => type === 'Int' ? String(amount)
    : type === 'Float' ? `${tickDouble(Math.fround(amount))}F` : tickDouble(amount);
  const locals = new Map(actions.flatMap((action, i) =>
    action.localName && action.localType ? [[action.localName, `visualLocal${i}`] as const] : []));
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
    if (kind === 'local') return [`${reference(action.localName!)} = ${input(action, 'value')}`];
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
        const value = action.operandType === type ? operand
          : vectorType(type) ? emitTickVector(action, ctor, operand)
          : action.operandType === 'String'
            ? `${operand}.trim().to${type}${type === 'Boolean' ? 'Strict' : ''}OrNull()${type === 'Float' || type === 'Double' ? '?.takeIf { it.isFinite() }' : ''} ?: ${lhs}`
            : `${operand}.to${type}()`;
        statement = `${lhs} = ${value}`;
      } else if (vectorType(type)) {
        const value = supplied ?? emitTickVector(action, ctor, operand);
        if (kind === 'set') statement = `${lhs} = ${value}`;
        else {
          const zero = literal(0, type === 'Vector3f' ? 'Float' : 'Double');
          const args = ['x', 'y', 'z'].map(axis => {
            const right = `visualOperand.${axis}`;
            return `${zeroGuard ? `if (${right} == ${zero}) ${lhs}.${axis} else ` : ''}${lhs}.${axis} ${op} ${right}`;
          });
          statement = `run {\n    val visualOperand = ${value}\n    ${lhs} = ${ctor}(${args.join(', ')})\n}`;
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
  if (actions[0]?.kind !== TICK_ENTRY) return actions.flatMap(emitAction);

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
        const lhs = action.target ? reference(action.target) : tick;
        const rhs = action.operand ? reference(action.operand) : literal(action.amount, action.target ? action.type : 'Int');
        const condition = input(action, 'condition') ?? `${lhs} ${action.comparison} ${rhs}`;
        lines.push(`            ${state} = if (${condition}) ${jump(action.next)} else ${jump(action.otherwise)}`);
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
  if (bounded) lines.push(`var visualFlowBudget = ${MAX_TICK_FLOW_STEPS}`);
  lines.push(...emitRegion(actions[0].next));
  return lines;
}
import { compileTickExpression, emitTickExpression, evaluateTickExpression, type TickExpression } from './tick-expression.ts';

