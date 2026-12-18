import assert from 'node:assert/strict';
import test from 'node:test';
import { compileTickExpression, emitTickExpression, evaluateTickExpression, scanTickPlaceholders } from '../src/modules/tick-expression.ts';

const table = new Map([
  ['a', 'Boolean'], ['b', 'Boolean'], ['c', 'Boolean'], ['d', 'Boolean'],
  ['e', 'Int'], ['f', 'Int'], ['g', 'Int'], ['angle', 'Float'], ['pos', 'Vec3']
]);
const run = (expression, scope) => evaluateTickExpression(expression, name => scope[name]);

test('parameter inputs support nested Kotlin if and compound Boolean precedence', () => {
  const value = compileTickExpression(
    'if ((a || b || c) && d || (e + f == g)) if (b) 10 else 20 else if (c) 30 else 40',
    table, 'Int'
  );
  assert.equal(run(value, { a: false, b: true, c: false, d: true, e: 1, f: 2, g: 4 }), 10);
  assert.equal(run(value, { a: false, b: false, c: false, d: false, e: 1, f: 3, g: 4 }), 20);
  assert.equal(run(value, { a: false, b: false, c: true, d: false, e: 1, f: 2, g: 4 }), 30);
  assert.equal(run(value, { a: false, b: false, c: false, d: false, e: 1, f: 2, g: 4 }), 40);
  const output = emitTickExpression(value, name => `this.${name}`);
  assert.match(output, /^[(]if .*this\.a.*[|][|].*this\.b/);
  assert.match(output, /10 else 20.*else .*30 else 40/);
});

test('unselected conditional and short-circuited operands are not read', () => {
  const condition = compileTickExpression('a || (b && !c)', table, 'Boolean');
  assert.equal(evaluateTickExpression(condition, name => {
    assert.equal(name, 'a');
    return true;
  }), true);
  const value = compileTickExpression('if (a) 5 else e', table);
  assert.equal(evaluateTickExpression(value, name => {
    assert.equal(name, 'a');
    return true;
  }), 5);
});

test('arithmetic matches bounded Int and Float precision in Kotlin', () => {
  assert.equal(run(compileTickExpression('e * f', table), { e: 123456789, f: 98452 }), Math.imul(123456789, 98452));
  assert.equal(run(compileTickExpression('-7 / 2', table), {}), -3);
  assert.equal(run(compileTickExpression('-2147483648 / -1', table), {}), -2147483648);
  const modulo = compileTickExpression('e % f', table);
  assert.equal(run(modulo, { e: 12, f: 0 }), 12);
  assert.match(emitTickExpression(modulo, name => name), /if \(right == 0\) left else left % right/);
  assert.equal(emitTickExpression(compileTickExpression('3.14 / 32', table), name => name), '(3.14 / 32.0)');
  const float = compileTickExpression('angle + 0.125F', table, 'Float');
  assert.equal(run(float, { angle: 0.2 }), Math.fround(Math.fround(0.2) + 0.125));
  assert.equal(run(compileTickExpression('3.5.toInt()', table), {}), 3);
});

test('math constants and scientific literals work in preview and Kotlin without runtime variables', () => {
  const value = compileTickExpression('PI / 32 + E * 2.5E-1 + 1e2', table, 'Double');
  assert.equal(evaluateTickExpression(value, name => assert.fail(`Unexpected lookup: ${name}`)),
    Math.PI / 32 + Math.E * 0.25 + 100);
  assert.match(emitTickExpression(value, () => assert.fail('Unexpected reference')), /kotlin\.math\.PI.*kotlin\.math\.E.*100\.0/);
  const explicit = compileTickExpression('PI + 1e-8', new Map([['PI', 'Double']]));
  assert.equal(run(explicit, { PI: 2 }), 2 + 1e-8);
  assert.equal(run(compileTickExpression('2e+1F', table, 'Float'), {}), 20);
  assert.deepEqual(scanTickPlaceholders('1e2%2 + %1 * 1e-2').slots, [1]);
  assert.throws(() => compileTickExpression('1e', table));
});

test('scalar math functions stay typed and export through kotlin.math', () => {
  const value = compileTickExpression('max(abs(-3), sqrt(16)) + sin(PI / 2) + cos(0)', table, 'Double');
  assert.equal(run(value, {}), 6);
  assert.match(emitTickExpression(value, name => name), /kotlin\.math\.max\(kotlin\.math\.abs.*kotlin\.math\.sqrt.*kotlin\.math\.sin.*kotlin\.math\.cos/);
  assert.throws(() => compileTickExpression('sqrt(1, 2)', table), /sqrt/);
  assert.throws(() => compileTickExpression('sin(pos)', table), /Vec3/);
});

test('foreach expressions produce typed lists and mapped vector values', () => {
  const expression = compileTickExpression('if (a) listOf(pos + Vec3d(1, pos.y, 0)) else listOf()', table, 'List<Vec3>');
  const values = { a: true, pos: { x: 2, y: 3, z: 4 } };
  assert.deepEqual(run(expression, values), [{ x: 3, y: 6, z: 4 }]);
  assert.deepEqual(run(expression, { ...values, pos: 'Vec3d(2.0, 3.0, 4.0)' }), [{ x: 3, y: 6, z: 4 }]);
  assert.deepEqual(run(expression, { ...values, a: false }), []);
  assert.deepEqual(run(compileTickExpression('listOf(1, 2, 3)', table), {}), [1, 2, 3]);
  assert.match(emitTickExpression(expression, name => name, 'Vec3d'), /listOf<Vec3d>\(.*Vec3d\(/);
  const string = compileTickExpression('"${notAVariable}\\n"', table, 'String');
  assert.equal(run(string), '${notAVariable}\n');
  assert.equal(emitTickExpression(string, () => ''), '"\\${notAVariable}\\u000a"');
  assert.equal(run(compileTickExpression('text == "Vec3(1, 2, 3)"', new Map([['text', 'String']])), { text: 'Vec3(1, 2, 3)' }), true);
});

test('invalid input reports scope, result type, and unsupported syntax', () => {
  assert.throws(() => compileTickExpression('outside + 1', table), /outside/);
  assert.throws(() => compileTickExpression('if (a) 1', table), /else/);
  assert.throws(() => compileTickExpression('if (a) true else 2', table), /分支类型/);
  assert.throws(() => compileTickExpression('e + f', table, 'Boolean'), /Boolean/);
  assert.throws(() => compileTickExpression('globalThis.alert(1)', table), /不支持/);
  assert.throws(() => compileTickExpression('pos.constructor', table), /不能读取/);
  assert.throws(() => compileTickExpression('listOf(true, 2)', table), /列表元素类型/);
  assert.throws(() => compileTickExpression(`${'('.repeat(260)}1${')'.repeat(260)}`, table), /语法项/);
});

test('placeholders, remainder, decimal literals and quoted placeholders are distinct', () => {
  const input = 'if (%1) %2 % %3 else if (5%2%1 == 0) %2 else 5%2.0';
  assert.deepEqual(scanTickPlaceholders(input).slots, [1, 2, 3]);
  assert.deepEqual(scanTickPlaceholders('"%3" == "%3" /* %4 */').slots, []);
  assert.deepEqual(scanTickPlaceholders('%1.normalize().x + %2').slots, [1, 2]);
  const expressions = ['true', '11', '3'].map(value => compileTickExpression(value, table));
  assert.equal(run(compileTickExpression(input, table, undefined, n => expressions[n - 1]), {}), 2);
});

test('vector and list members are typed, chainable and lower to portable Kotlin', () => {
  const evaluate = text => run(compileTickExpression(text, table), { pos: { x: 3, y: 4, z: 0 } });
  assert.equal(evaluate('pos.length()'), 5);
  assert.equal(evaluate('pos.lengthSquared()'), 25);
  assert.equal(evaluate('pos.normalize().x'), 0.6);
  assert.deepEqual(evaluate('Vec3(0, 0, 0).normalize()'), { x: 0, y: 0, z: 0 });
  assert.equal(evaluate('pos.dot(Vec3(2, 3, 1))'), 18);
  assert.deepEqual(evaluate('pos.cross(Vec3(0, 0, 1))'), { x: 4, y: -3, z: 0 });
  assert.equal(evaluate('pos.distanceTo(Vec3(3, 4, 5))'), 5);
  assert.equal(evaluate('listOf(pos).append(pos.normalize()).get(1).y'), 0.8);
  assert.equal(evaluate('listOf(1, 2).take(-1).isEmpty()'), true);
  assert.equal(evaluate('listOf(1, 2).get(5)'), 0);
  assert.equal(evaluate('listOf(pos).contains(Vec3(3, 4, 0))'), true);
  assert.equal(evaluate('listOf(1, 2).take(1).size'), 1);
  assert.match(emitTickExpression(compileTickExpression('listOf(pos).get(0).normalize()', table), name => name, 'Vec3d'),
    /getOrElse\(0\).*kotlin\.math\.sqrt.*Vec3d\(/);
  assert.throws(() => compileTickExpression('pos.dot(4)', table), /Vec3/);
});
