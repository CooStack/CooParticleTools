import { compileTickActions, emitTickActions, runTickActions } from '../src/modules/tick-actions.ts';

const flow = [
  { id: 'entry', kind: 'entry', next: 'assign' },
  { id: 'assign', kind: 'set', target: 'result', next: 'vector', inputs: { value: 'sum' } },
  { id: 'vector', kind: 'set', target: 'direction', next: 'end', inputs: { value: 'cross' } },
  { id: 'sum', kind: 'mathAdd', inputs: { 'slot-1': 'dot', 'slot-2': 'list' } },
  { id: 'dot', kind: 'vectorDot', inputs: { 'slot-1': 'normal' }, expressions: { 'slot-2': 'Vector3f(2, 3, 0)' } },
  { id: 'normal', kind: 'vectorNormalize', expressions: { 'slot-1': 'Vector3f(3, 4, 0)' } },
  { id: 'list', kind: 'expression', expressions: { value: '%1.take(2).append(3.0F).last() + %2.get(5)', 'slot-1': 'listOf(1.0F, 2.0F)', 'slot-2': 'listOf(5.0F)' } },
  { id: 'cross', kind: 'vectorCross', expressions: { 'slot-1': 'Vec3(2, 3, 4)', 'slot-2': 'Vec3(5, 6, 7)' } },
  { id: 'end', kind: 'end' },
];
const { actions, errors } = compileTickActions(flow, [{ name: 'result', type: 'Float' }, { name: 'direction', type: 'Vec3' }]);
if (errors.length) throw new Error(errors.join('\n'));

const values = { result: 0, direction: { x: 0, y: 0, z: 0 } };
runTickActions(actions, 0, values);
const { x, y, z } = values.direction;
const kotlin = emitTickActions(actions, '0', name => name, undefined, undefined, 'Vec3d');
console.log(`data class Vec3d(val x: Double, val y: Double, val z: Double)
data class Vector3f(val x: Float, val y: Float, val z: Float)
fun main() {
    var result = Float.NaN
    var direction = Vec3d(0.0, 0.0, 0.0)
${kotlin.map(line => `    ${line}`).join('\n')}
    check(result == ${values.result}F)
    check(direction == Vec3d(${x}.0, ${y}.0, ${z}.0))
    println("Kotlin and preview agree: " + result + " " + direction)
}`);
