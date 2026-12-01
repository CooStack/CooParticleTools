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
function supported(type: string): boolean {
  const item = listItem(type);
  return item ? supported(item) : numericTypes.has(type) || vectors.has(type) || type === 'Boolean' || type === 'String';
}

type Atom = number | boolean | string;
type Op = { kind: 'unary'; op: string } | { kind: 'binary'; op: string; operandType: string };
type Form = { kind: 'cast' | 'if' | 'vector' | 'list' } | Op
  | { kind: 'literal'; value: Atom } | { kind: 'variable'; name: string }
  | { kind: 'component'; axis: typeof axes[number] };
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

function numeric(expr: TickExpression) {
  if (!numericTypes.has(expr.type)) throw new Error(`需要数值，实际是 ${expr.type}`);
  return expr;
}

export function compileTickExpression(source: string, symbols: ReadonlyMap<string, string>, expected?: string): TickExpression {
  const text = source.trim();
  if (!text) throw new Error('请输入表达式');
  if (text.length > 2048) throw new Error('表达式过长');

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
        const type = normalizeType(symbols.get(syntax.name) || '');
        if (!supported(type)) throw new Error(`当前节点没有可用变量 ${syntax.name}`);
        return node(type, { kind: 'variable', name: syntax.name });
      }
      case 'group': return check(syntax.expression, context);
      case 'member': {
        const object = check(syntax.object);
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
        } else if (callee.kind === 'member' && !args.length) {
          const type = callee.property.slice(2);
          if (callee.property.startsWith('to') && numericTypes.has(type)) return cast(numeric(check(callee.object)), type);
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
  const expression = check(parseGeneratorExpression(text, 512) as Syntax, target);
  return target ? ensureType(expression, target) : expression;
}

type Vector = Record<typeof axes[number], number>;
function vector(x: number, y: number, z: number): Vector {
  return { x, y, z };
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

export function emitTickExpression(expr: TickExpression, reference: (name: string) => string, vec3Type = 'Vec3'): string {
  const emit = (child: TickExpression) => emitTickExpression(child, reference, vec3Type);
  const kotlinType = (type: string) => type.replace(/\bVec3\b/g, vec3Type);
  const [left, right, third] = expr.args;
  switch (expr.kind) {
    case 'literal': return emitLiteral(expr.value, expr.type);
    case 'variable': return reference(expr.name);
    case 'component': return `(${emit(left)}).${expr.axis}`;
    case 'cast': return `(${emit(left)}).to${expr.type}()`;
    case 'if': return `(if (${emit(left)}) ${emit(right)} else ${emit(third)})`;
    case 'list': return `listOf<${kotlinType(listItem(expr.type)!)}>(${expr.args.map(emit).join(', ')})`;
    case 'vector': return `${kotlinType(expr.type)}(${expr.args.map(emit).join(', ')})`;
    case 'unary': return `(${expr.op}(${emit(left)}))`;
    case 'binary': {
      const l = emit(left);
      const r = emit(right);
      const op = expr.op;
      const guarded = op === '/' || op === '%';
      const both = (body: string) => `Pair(${l}, ${r}).let { (__tickLeft, __tickRight) -> ${body} }`;
      const operation = (a: string, b: string, type: string) => guarded
        ? `if (${b} == ${emitLiteral(0, type)}) ${a} else ${a} ${op} ${b}` : `${a} ${op} ${b}`;
      if (vectorType(expr.operandType)) {
        const type = componentType(expr.operandType);
        if (op === '==' || op === '!=') {
          const equality = axes.map(axis => `__tickLeft.${axis} == __tickRight.${axis}`).join(' && ');
          return both(op === '==' ? equality : `!(${equality})`);
        }
        const components = axes.map(axis => operation(`__tickLeft.${axis}`, `__tickRight.${axis}`, type));
        return both(`${kotlinType(expr.type)}(${components.join(', ')})`);
      }
      if (guarded) return both(operation('__tickLeft', '__tickRight', expr.operandType));
      return `(${l} ${op} ${r})`;
    }
  }
}
