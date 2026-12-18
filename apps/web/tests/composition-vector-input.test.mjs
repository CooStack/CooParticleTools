import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { installExpressionEditorMethods } from '../src/modules/composition/editor/expression_editor_mixin.ts';

class Editor {}
installExpressionEditorMethods(Editor);

test('direction completion offers only RelativeLocation expressions and typed vector variables', () => {
  const editor = new Editor();
  editor.state = {
    globalVars: [
      { name: 'direction', type: 'Vec3' },
      { name: 'offset', type: 'RelativeLocation' },
      { name: 'speed', type: 'Double' },
      { name: 'normal', type: 'Vector3f' }
    ],
    globalConsts: [{ name: 'up', type: 'RelativeLocation' }]
  };
  const items = editor.getExprCompletions({ dataset: { expressionType: 'RelativeLocation' } });
  assert.ok(items.includes('RelativeLocation($00.0, 0.0, 0.0)'));
  assert.ok(items.includes('RelativeLocation.yAxis()'));
  for (const item of ['direction.asRelative()', 'offset', 'normal.asRelative()', 'up']) assert.ok(items.includes(item));
  for (const item of ['speed', 'direction', 'currentAge', 'addPreTickAction { }']) assert.ok(!items.includes(item));
});

test('direction and axis editors use one expression input without preset/manual controls', () => {
  const source = readFileSync(new URL('../src/components/composition/project/CompositionProjectInspector.vue', import.meta.url), 'utf8');
  assert.match(source, /data-axis-field="axisExpr"/);
  assert.match(source, /<TickActionEditor title="根组合显示行为"/);
  assert.doesNotMatch(source, /data-act="add-display-action"/);
  assert.ok(!source.includes('<span>to 预设</span>'));
  assert.ok(!source.includes('<span>轴向预设</span>'));
  assert.ok(!source.includes('>套用手动输入</button>'));
});
