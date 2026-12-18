// @ts-expect-error The existing expression parser exposes an untyped AST.
import { parseGeneratorExpression } from './generator/typed-expression.js';
import { parseGeneratorVectorValue } from './generator/parameter-values.ts';

const numericTypes = new Set(['Int', 'Float', 'Double']);
const vectors = new Set(['Vec3', 'RelativeLocation', 'Vector3f']);
const axes = ['x', 'y', 'z'] as const;
const arithmeticOps = new Set(['+', '-', '*', '/', '%']);
const comparisons = new Set(['==', '!=', '<', '<=', '>', '>=']);
const componentType = (type: string) => type === 'Vector3f' ? 'Float' : 'Double';
const normalizeType = (type: string) => type === 'Vec3d' ? 'Vec3' : type;
const listItem = (type?: string) => type?.match(/^List<(.+)>$/)?.[1];
const vectorType = (type: string) => vectors.has(type);
const vectorMethods = ['length', 'lengthSquared', 'normalize', 'dot', 'cross', 'distanceTo'];
const listMethods = ['get', 'first', 'last', 'isEmpty', 'contains', 'append', 'take'];
export const tickMathConstants = { E: Math.E, PI: Math.PI } as const;
export const tickMathFunctions = { sin: 1, cos: 1, abs: 1, sqrt: 1, min: 2, max: 2, degToRad: 1 } as const;
type MathFunction = keyof typeof tickMathFunctions;
export function tickExpressionMembers(type: string) {
  return vectorType(type) ? [...axes, ...vectorMethods] : listItem(type) ? ['size', ...listMethods] : [];
}

// A placeholder starts an operand; a '%' after an operand still means remainder.
export function scanTickPlaceholders(source: string, replace = (index: number) => `__tickPort${index}`) {
  const slots = new Set<number>();
  const parens: boolean[] = [];
  let operand = true;
  let afterIf = false;
  const text = source.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\/|%([1-9]\d?)(?!\w|\.\d)|[A-Za-z_]\w*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fFdDlL]?|\s+|./g,
    (token: string, index: string | undefined) => {
      if (/^\s|^\/\/|^\/\*/.test(token)) return token;
      const conditional = afterIf;
      afterIf = token === 'if';
      if (index && operand) {
        const slot = Number(index);
        slots.add(slot);
        operand = false;
        return replace(slot);
      }
      if (index) {
        operand = false;
        return token;
      }
      if (token === '(') parens.push(conditional);
      operand = token === ')' ? parens.pop() === true
        : token === 'else' || afterIf || /^[,(+\-*/%<>=!&|]$/.test(token);
      return token;
    });
  return { text, slots: [...slots].sort((a, b) => a - b) };
}
function supported(type: string): boolean {
  const item = listItem(type);
  return item ? supported(item) : numericTypes.has(type) || vectors.has(type) || type === 'Boolean' || type === 'String';
}

type Atom = number | boolean | string;
type Op = { kind: 'unary'; op: string } | { kind: 'binary'; op: string; operandType: string };
type Form = { kind: 'cast' | 'if' | 'vector' | 'list' } | Op
  | { kind: 'literal'; value: Atom } | { kind: 'variable'; name: string }
  | { kind: 'mathConstant'; name: keyof typeof tickMathConstants } | { kind: 'mathCall'; name: MathFunction }
  | { kind: 'component'; axis: typeof axes[number] } | { kind: 'method'; name: string };
export type TickExpression = Form & { type: string; args: TickExpression[] };

type Syntax =
  | { kind: 'literal'; value: unknown; type: string }
  | { kind: 'identifier'; name: string }
  | { kind: 'group'; expression: Syntax }
  | { kind: 'member'; object: Syntax; property: string }
  | { kind: 'call'; callee: Syntax; args: Syntax[] }
  | { kind: 'unary'; op: string; argument: Syntax }
  | { kind: 'binary'; op: string; left: Syntax; right: Syntax }
  | { kind: 'conditional'; condition: Syntax; consequent: Syntax; alternate: Syntax };

function node(type: string, form: Form, ...args: TickExpression[]): TickExpression {
  return { type, ...form, args };
}

function cast(expr: TickExpression, type: string): TickExpression {
  return expr.type === type ? expr : node(type, { kind: 'cast' }, expr);
}

function component(expr: TickExpression, axis: typeof axes[number]): TickExpression {
  return node(componentType(expr.type), { kind: 'component', axis }, expr);
}

function commonType(left: string, right: string) {
  if (left === right) return left;
  if (!numericTypes.has(left) || !numericTypes.has(right)) return '';
  return left === 'Double' || right === 'Double' ? 'Double' : 'Float';
}

function ensureType(expr: TickExpression, type: string) {
  if (expr.type === type || commonType(expr.type, type) === type) return cast(expr, type);
  throw new Error(`需要 ${type}，实际是 ${expr.type}`);
}
export const fitTickExpression = (expr: TickExpression, type?: string) => type ? ensureType(expr, normalizeType(type)) : expr;

function numeric(expr: TickExpression) {
  if (!numericTypes.has(expr.type)) throw new Error(`需要数值，实际是 ${expr.type}`);
  return expr;
}

export function compileTickExpression(source: string, symbols: ReadonlyMap<string, string>, expected?: string,
  slotValue?: (slot: number) => TickExpression): TickExpression {
  const text = source.trim();
  if (!text) throw new Error('请输入表达式');
  if (text.length > 2048) throw new Error('表达式过长');

  const { text: expanded, slots } = scanTickPlaceholders(text);
  if (/\b__tickPort\d+\b/.test(text)) throw new Error('不支持的变量名');
  function check(syntax: Syntax, context?: string): TickExpression {
    switch (syntax.kind) {
      case 'literal': {
        const { type, value } = syntax;
        if (type === 'Int' && Number(value) > 2147483647) throw new Error('整数超出 Int 范围');
        if (type === 'Float' && !Number.isFinite(Math.fround(Number(value)))) throw new Error('数值超出 Float 范围');
        if (!supported(type)) throw new Error(`不支持 ${type} 字面量`);
        return node(type, { kind: 'literal', value: value as Atom });
      }
      case 'identifier': {
        const slot = /^__tickPort(\d+)$/.exec(syntax.name);
        if (slot && slots.includes(Number(slot[1]))) {
          if (!slotValue) throw new Error(`输入 %${slot[1]} 未连接`);
          return slotValue(Number(slot[1]));
        }
        if (!symbols.has(syntax.name) && Object.hasOwn(tickMathConstants, syntax.name)) {
          return node('Double', { kind: 'mathConstant', name: syntax.name as keyof typeof tickMathConstants });
        }
        const type = normalizeType(symbols.get(syntax.name) || '');
        if (!supported(type)) throw new Error(`当前节点没有可用变量 ${syntax.name}`);
        return node(type, { kind: 'variable', name: syntax.name });
      }
      case 'group': return check(syntax.expression, context);
      case 'member': {
        const object = check(syntax.object);
        if (syntax.property === 'size' && listItem(object.type)) return node('Int', { kind: 'method', name: 'size' }, object);
        const axis = axes.find(item => item === syntax.property);
        if (!axis || !vectorType(object.type)) throw new Error(`不能读取 ${object.type}.${syntax.property}`);
        return component(object, axis);
      }
      case 'unary': {
        const { argument, op } = syntax;
        if (op === '-' && argument.kind === 'literal' && argument.type === 'Int' && argument.value === 2147483648) {
          return node('Int', { kind: 'literal', value: -2147483648 });
        }
        const checked = check(argument);
        const operand = op === '!' ? ensureType(checked, 'Boolean') : numeric(checked);
        return node(operand.type, { kind: 'unary', op }, operand);
      }
      case 'conditional': {
        const condition = ensureType(check(syntax.condition), 'Boolean');
        const yes = check(syntax.consequent, context);
        const no = check(syntax.alternate, context);
        const type = commonType(yes.type, no.type);
        if (!type) throw new Error(`分支类型不一致：${yes.type} 与 ${no.type}`);
        return node(type, { kind: 'if' }, condition, cast(yes, type), cast(no, type));
      }
      case 'call': {
        const { callee, args } = syntax;
        if (callee.kind === 'identifier') {
          if (Object.hasOwn(tickMathFunctions, callee.name)) {
            const name = callee.name as MathFunction;
            const count = tickMathFunctions[name];
            if (args.length !== count) throw new Error(`${name} 需要 ${count} 个参数`);
            return node('Double', { kind: 'mathCall', name }, ...args.map(arg => cast(numeric(check(arg)), 'Double')));
          }
          const type = normalizeType(callee.name);
          if (vectorType(type)) {
            if (args.length !== 3) throw new Error(`${callee.name} 需要三个坐标`);
            return node(type, { kind: 'vector' }, ...args.map(arg => cast(numeric(check(arg)), componentType(type))));
          }
          if (callee.name === 'listOf') {
            const expectedItem = listItem(context);
            const values = args.map(arg => check(arg, expectedItem));
            const item = expectedItem || values.reduce((type, value, index) => index === 0 ? value.type : commonType(type, value.type), '');
            if (!item) throw new Error(values.length ? '列表元素类型不一致' : '空列表需要明确的元素类型');
            return node(`List<${item}>`, { kind: 'list' }, ...values.map(value => ensureType(value, item)));
          }
        } else if (callee.kind === 'member') {
          const type = callee.property.slice(2);
          const name = callee.property;
          if (!vectorMethods.includes(name) && !listMethods.includes(name) && !(name.startsWith('to') && numericTypes.has(type))) {
            throw new Error('不支持此函数调用');
          }
          const object = check(callee.object);
          if (!args.length && name.startsWith('to') && numericTypes.has(type)) return cast(numeric(object), type);
          const item = listItem(object.type);
          if (vectorType(object.type) && vectorMethods.includes(name)) {
            const takesVector = ['dot', 'cross', 'distanceTo'].includes(name);
            if (args.length !== Number(takesVector)) throw new Error(`${name} 需要 ${Number(takesVector)} 个参数`);
            const output = name === 'normalize' || name === 'cross' ? object.type : componentType(object.type);
            return node(output, { kind: 'method', name }, object, ...args.map(arg => ensureType(check(arg), object.type)));
          }
          if (item && listMethods.includes(name)) {
            const parameter = name === 'get' || name === 'take' ? 'Int' : name === 'contains' || name === 'append' ? item : '';
            if (args.length !== Number(!!parameter)) throw new Error(`${name} 需要 ${Number(!!parameter)} 个参数`);
            const output = ['isEmpty', 'contains'].includes(name) ? 'Boolean'
              : ['append', 'take'].includes(name) ? object.type : item;
            return node(output, { kind: 'method', name }, object, ...args.map(arg => ensureType(check(arg, parameter), parameter)));
          }
        }
        throw new Error('不支持此函数调用');
      }
      case 'binary': {
        const { op } = syntax;
        const left = check(syntax.left);
        const right = check(syntax.right);
        if (op === '&&' || op === '||') {
          return node('Boolean', { kind: 'binary', op, operandType: 'Boolean' }, ensureType(left, 'Boolean'), ensureType(right, 'Boolean'));
        }
        const operandType = commonType(left.type, right.type);
        const arithmetic = arithmeticOps.has(op);
        const comparison = comparisons.has(op);
        const equality = op === '==' || op === '!=';
        if (numericTypes.has(operandType) && (arithmetic || comparison)
          || equality && (operandType === 'String' || operandType === 'Boolean')) {
          return node(comparison ? 'Boolean' : operandType, { kind: 'binary', op, operandType }, cast(left, operandType), cast(right, operandType));
        }
        if ((arithmetic || equality) && vectorType(operandType)) {
          return node(equality ? 'Boolean' : operandType, { kind: 'binary', op, operandType }, left, right);
        }
        throw new Error(`不支持 ${left.type} ${op} ${right.type}`);
      }
    }
  }

  const target = expected && normalizeType(expected);
  const expression = check(parseGeneratorExpression(expanded, 512) as Syntax, target);
  return target ? ensureType(expression, target) : expression;
}

type Vector = Record<typeof axes[number], number>;
function vector(x: number, y: number, z: number): Vector {
  return { x, y, z };
}

function defaultValue(type: string): unknown {
  return vectorType(type) ? vector(0, 0, 0) : listItem(type) ? [] : type === 'Boolean' ? false : type === 'String' ? '' : 0;
}

function evaluateMethod(name: string, type: string, source: unknown, input: unknown) {
  if (Array.isArray(source)) {
    if (name === 'size') return source.length;
    if (name === 'isEmpty') return source.length === 0;
    if (name === 'contains') return source.some(item => item && input && typeof item === 'object' && typeof input === 'object'
      ? axes.every(axis => item[axis] === (input as Vector)[axis]) : item === input);
    if (name === 'append') return [...source, input];
    if (name === 'take') return source.slice(0, Math.max(0, Number(input)));
    return source[name === 'first' ? 0 : name === 'last' ? source.length - 1 : Number(input)] ?? defaultValue(type);
  }
  const { x, y, z } = source as Vector;
  const rhs = input as Vector;
  const n = (number: number) => coerceNumber(number, componentType(type));
  const squared = (a: number, b: number, c: number) => a * a + b * b + c * c;
  const magnitude = squared(x, y, z);
  if (name === 'lengthSquared') return coerceNumber(magnitude, type);
  if (name === 'length') return coerceNumber(Math.sqrt(magnitude), type);
  if (name === 'dot') return coerceNumber(x * rhs.x + y * rhs.y + z * rhs.z, type);
  if (name === 'cross') return vector(n(y * rhs.z - z * rhs.y), n(z * rhs.x - x * rhs.z), n(x * rhs.y - y * rhs.x));
  if (name === 'distanceTo') return coerceNumber(Math.sqrt(squared(x - rhs.x, y - rhs.y, z - rhs.z)), type);
  const length = Math.sqrt(magnitude);
  return length === 0 ? vector(0, 0, 0) : vector(n(x / length), n(y / length), n(z / length));
}

function coerceNumber(value: unknown, type: string): number {
  const number = Number(value);
  if (type === 'Float') return Math.fround(number);
  if (type === 'Int') return number | 0;
  return number;
}

function evaluateOperator(op: string, left: Atom, right: Atom, type: string) {
  if (op === '==') return left === right;
  if (op === '!=') return left !== right;
  const a = Number(left);
  const b = Number(right);
  if (op === '<') return a < b;
  if (op === '<=') return a <= b;
  if (op === '>') return a > b;
  if (op === '>=') return a >= b;
  if (op === '*' && type === 'Int') return Math.imul(a, b);
  return coerceNumber(op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b
    : b === 0 ? a : op === '/' ? a / b : a % b, type);
}

export function evaluateTickExpression(expr: TickExpression, read: (name: string) => unknown): unknown {
  const evaluate = (child: TickExpression) => evaluateTickExpression(child, read);
  const [left, right, third] = expr.args;
  switch (expr.kind) {
    case 'literal': return numericTypes.has(expr.type) ? coerceNumber(expr.value, expr.type) : expr.value;
    case 'mathConstant': return tickMathConstants[expr.name];
    case 'mathCall': {
      const value = Number(evaluate(left));
      if (expr.name === 'degToRad') return value * (Math.PI / 180);
      return expr.name === 'min' || expr.name === 'max'
        ? Math[expr.name](value, Number(evaluate(right))) : Math[expr.name](value);
    }
    case 'variable': {
      const value = read(expr.name);
      if (numericTypes.has(expr.type)) return coerceNumber(value, expr.type);
      if (vectorType(expr.type)) {
        const { x, y, z } = value && typeof value === 'object' ? value as Vector : parseGeneratorVectorValue(expr.type, value);
        const type = componentType(expr.type);
        return vector(coerceNumber(x, type), coerceNumber(y, type), coerceNumber(z, type));
      }
      return value;
    }
    case 'cast': {
      const value = Number(evaluate(left));
      if (expr.type === 'Int') return Number.isNaN(value) ? 0
        : Math.max(-2147483648, Math.min(2147483647, Math.trunc(value))) | 0;
      return coerceNumber(value, expr.type);
    }
    case 'component': return (evaluate(left) as Vector)[expr.axis];
    case 'method': return evaluateMethod(expr.name, expr.type, evaluate(left), right && evaluate(right));
    case 'list': return expr.args.map(evaluate);
    case 'vector': return vector(Number(evaluate(left)), Number(evaluate(right)), Number(evaluate(third)));
    case 'if': return evaluate(evaluate(left) === true ? right : third);
    case 'unary': {
      const value = evaluate(left);
      return expr.op === '!' ? value !== true : coerceNumber(expr.op === '-' ? -Number(value) : Number(value), expr.type);
    }
    case 'binary': {
      const a = evaluate(left);
      if (expr.op === '&&') return a === true && evaluate(right) === true;
      if (expr.op === '||') return a === true || evaluate(right) === true;
      const b = evaluate(right);
      if (vectorType(expr.operandType)) {
        const l = a as Vector;
        const r = b as Vector;
        if (expr.op === '==' || expr.op === '!=') {
          return axes.every(axis => l[axis] === r[axis]) === (expr.op === '==');
        }
        const onAxis = (axis: typeof axes[number]) => Number(evaluateOperator(expr.op, l[axis], r[axis], componentType(expr.operandType)));
        return vector(onAxis('x'), onAxis('y'), onAxis('z'));
      }
      return evaluateOperator(expr.op, a as Atom, b as Atom, expr.operandType);
    }
  }
}

function emitLiteral(value: Atom, type: string): string {
  if (type === 'String') return `"${String(value).replace(/[\x00-\x1f"\\$]/g, ch => {
    if (ch === '"' || ch === '\\' || ch === '$') return `\\${ch}`;
    return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
  })}"`;
  if (type === 'Int' || type === 'Boolean') return String(value);
  const text = String(coerceNumber(value, type));
  return `${/[.e]/i.test(text) ? text : `${text}.0`}${type === 'Float' ? 'F' : ''}`;
}

function isNonzeroNumberLiteral(expr: TickExpression): boolean {
  if (expr.kind === 'literal') return typeof expr.value === 'number' && coerceNumber(expr.value, expr.type) !== 0;
  if (expr.kind === 'unary' && (expr.op === '-' || expr.op === '+')) return isNonzeroNumberLiteral(expr.args[0]);
  return false;
}

function emitMethod(name: string, type: string, sourceType: string, left: string, right: string | undefined, ctor: (type: string) => string) {
  const zero = (result: string): string => vectorType(result)
    ? `${ctor(result)}(${Array(3).fill(emitLiteral(0, componentType(result))).join(', ')})`
    : listItem(result) ? `emptyList<${ctor(listItem(result)!)}>()` : emitLiteral(defaultValue(result) as Atom, result);
  if (listItem(sourceType)) {
    const source = `(${left})`;
    if (name === 'size' || name === 'isEmpty') return `${source}.${name}${name === 'size' ? '' : '()'}`;
    if (name === 'append') return `(${source} + listOf(${right}))`;
    if (name === 'take') return `${source}.take((${right}).coerceAtLeast(0))`;
    if (name === 'get') return `${source}.getOrElse(${right}) { ${zero(type)} }`;
    if (name !== 'contains') return `${source}.${name}OrNull() ?: ${zero(type)}`;
    const equality = vectorType(listItem(sourceType)!)
      ? axes.map(axis => `__tickItem.${axis} == __tickNeedle.${axis}`).join(' && ')
      : '__tickItem == __tickNeedle';
    return `Pair(${left}, ${right}).let { (__tickItems, __tickNeedle) -> __tickItems.any { __tickItem -> ${equality} } }`;
  }
  const a = axes.map(axis => `__tickA.${axis}${sourceType === 'Vector3f' ? '.toDouble()' : ''}`);
  const b = axes.map(axis => `__tickB.${axis}${sourceType === 'Vector3f' ? '.toDouble()' : ''}`);
  const out = (value: string) => componentType(sourceType) === 'Float' ? `(${value}).toFloat()` : value;
  const vec = (values: string[]) => `${ctor(sourceType)}(${values.map(out).join(', ')})`;
  const square = (parts: string[]) => parts.map(value => `(${value}) * (${value})`).join(' + ');
  const length = `kotlin.math.sqrt(${square(a)})`;
  if (name === 'length' || name === 'lengthSquared' || name === 'normalize') {
    const result = name === 'length' ? out(length) : name === 'lengthSquared' ? out(square(a))
      : `val __tickLength = ${length}; if (__tickLength == 0.0) ${zero(type)} else ${vec(a.map(value => `${value} / __tickLength`))}`;
    return `(${left}).let { __tickA -> ${result} }`;
  }
  const expression = name === 'dot' ? out(a.map((value, i) => `${value} * ${b[i]}`).join(' + '))
    : name === 'cross' ? vec([0, 1, 2].map(i => `${a[(i + 1) % 3]} * ${b[(i + 2) % 3]} - ${a[(i + 2) % 3]} * ${b[(i + 1) % 3]}`))
      : out(`kotlin.math.sqrt(${square(a.map((value, i) => `${value} - ${b[i]}`))})`);
  return `Pair(${left}, ${right}).let { (__tickA, __tickB) -> ${expression} }`;
}

export function emitTickExpression(expr: TickExpression, reference: (name: string) => string, vec3Type = 'Vec3'): string {
  const emit = (child: TickExpression) => emitTickExpression(child, reference, vec3Type);
  const kotlinType = (type: string) => type.replace(/\bVec3\b/g, vec3Type);
  const [left, right, third] = expr.args;
  switch (expr.kind) {
    case 'literal': return emitLiteral(expr.value, expr.type);
    case 'mathConstant': return `kotlin.math.${expr.name}`;
    case 'mathCall': return `${expr.name === 'degToRad' ? 'Math.toRadians' : `kotlin.math.${expr.name}`}(${expr.args.map(emit).join(', ')})`;
    case 'variable': return reference(expr.name);
    case 'component': return `(${emit(left)}).${expr.axis}`;
    case 'method': return `(${emitMethod(expr.name, expr.type, left.type, emit(left), right && emit(right), kotlinType)})`;
    case 'cast': {
      if (left.kind === 'literal' && left.type === 'Int' && expr.type === 'Double') return emitLiteral(left.value, expr.type);
      return `(${emit(left)}).to${expr.type}()`;
    }
    case 'if': return `(if (${emit(left)}) ${emit(right)} else ${emit(third)})`;
    case 'list': return `listOf<${kotlinType(listItem(expr.type)!)}>(${expr.args.map(emit).join(', ')})`;
    case 'vector': return `${kotlinType(expr.type)}(${expr.args.map(emit).join(', ')})`;
    case 'unary': return `(${expr.op}(${emit(left)}))`;
    case 'binary': {
      const l = emit(left);
      const r = emit(right);
      const op = expr.op;
      const guarded = op === '/' || op === '%';
      const both = (body: string) => `Pair(${l}, ${r}).let { (left, right) -> ${body} }`;
      const operation = (a: string, b: string, type: string) => guarded
        ? `if (${b} == ${emitLiteral(0, type)}) ${a} else ${a} ${op} ${b}` : `${a} ${op} ${b}`;
      if (vectorType(expr.operandType)) {
        const type = componentType(expr.operandType);
        if (op === '==' || op === '!=') {
          const equality = axes.map(axis => `left.${axis} == right.${axis}`).join(' && ');
          return both(op === '==' ? equality : `!(${equality})`);
        }
        const components = axes.map(axis => operation(`left.${axis}`, `right.${axis}`, type));
        return both(`${kotlinType(expr.type)}(${components.join(', ')})`);
      }
      const denominator = right.kind === 'cast' && right.args[0].type === 'Int' ? right.args[0] : right;
      if (guarded && !isNonzeroNumberLiteral(denominator)) return both(operation('left', 'right', expr.operandType));
      return `(${l} ${op} ${r})`;
    }
  }
}
