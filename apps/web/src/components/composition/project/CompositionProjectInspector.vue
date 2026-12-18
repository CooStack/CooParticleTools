<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import NumericInput from '../../NumericInput.vue';
import VectorInput from '../../VectorInput.vue';
import CustomSelect from '../../CustomSelect.vue';
import TickActionEditor from '../../TickActionEditor.vue';
import { projectHost, projectModel, disconnectCompositionProject, type GlobalType, type ProjectValue, type ScaleState } from '../../../modules/composition/project/model.ts';
import { prependTickActions, readTickVector } from '../../../modules/tick-actions.ts';

const root = ref<HTMLElement | null>(null);
const model = computed(() => projectModel.value);
const host = computed(() => projectHost.value);
const types: GlobalType[] = ['Int', 'Long', 'Float', 'Double', 'Boolean', 'String', 'Vec3', 'RelativeLocation', 'Vector3f'];
const displayTypes = [
  ['rotateToPoint', 'rotateToPoint(dir)'], ['rotateAsAxis', 'rotateAsAxis(angle)'],
  ['rotateToWithAngle', 'rotateToWithAngle(to, angle)'], ['expression', '表达式']
] as const;
const presets = computed(() => {
  const rows = ['RelativeLocation.yAxis()', 'RelativeLocation(0.0, 1.0, 0.0)'];
  for (const item of model.value?.globalVars || []) {
    if (item.type === 'RelativeLocation') rows.push(item.name);
    if (item.type === 'Vec3' || item.type === 'Vector3f') rows.push(`${item.name}.asRelative()`);
  }
  return Array.from(new Set(rows));
});
const anglePresets = computed(() => ['speed / 180 * PI', 'PI / 180', '0.01', '0.05', 'PI * 0.1']);
const migratedDisplay = computed(() => {
  const items = model.value?.displayActions || [];
  const actions = [];
  for (const item of items) {
    if (item.type === 'expression' || (item.type !== 'rotateToPoint' && item.angleMode === 'expr')) return [];
    const raw = item.toExpr.trim();
    const target = [...(model.value?.globalVars || []), ...(model.value?.globalConsts || [])]
      .find(symbol => ['Vec3', 'RelativeLocation', 'Vector3f'].includes(symbol.type) && (symbol.name === raw || `${symbol.name}.asRelative()` === raw));
    const axis = /^RelativeLocation\.([xyz])Axis\(\)$/.exec(raw)?.[1];
    const literal = /^(?:RelativeLocation|Vec3d?|Vector3f)\s*\([^()]+\)(?:\.asRelative\(\))?$/.test(raw);
    const vector = axis ? { x: Number(axis === 'x'), y: Number(axis === 'y'), z: Number(axis === 'z') } : readTickVector(literal ? raw : '');
    if (item.type !== 'rotateAsAxis' && !target && (!Object.values(vector).every(Number.isFinite) || !Object.values(vector).some(Boolean))) return [];
    actions.push({
      kind: item.type === 'rotateAsAxis' ? 'composeRotate' : item.type === 'rotateToPoint' ? 'composeFace' : 'composeFaceSpin',
      amount: item.angleUnit === 'rad' ? item.angleValue * 180 / Math.PI : item.angleValue,
      vector, operand: target?.name
    });
  }
  return actions;
});
function migrateDisplay() {
  if (migratedDisplay.value.length) host.value?.migrateDisplayActions(prependTickActions(model.value?.tickActions, migratedDisplay.value));
}

function value(event: Event): string {
  return event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement
    ? event.target.value : '';
}
function checked(event: Event): boolean { return event.target instanceof HTMLInputElement && event.target.checked; }
function field(fieldName: string, event: Event): void { host.value?.updateProjectField(fieldName, event.target instanceof HTMLInputElement && event.target.type === 'checkbox' ? checked(event) : value(event)); }
function numericField(fieldName: string, next: string | number): void { host.value?.updateProjectField(fieldName, next); }
function axis(fieldName: string, event: Event): void { host.value?.updateProjectAxis(fieldName, value(event)); }
function scale(fieldName: string, next: ProjectValue): void { host.value?.updateProjectScale(fieldName, next); }
function alpha(fieldName: string, next: ProjectValue): void { host.value?.updateProjectAlpha(fieldName, next); }
function global(kind: 'var' | 'const', index: number, fieldName: string, event: Event): void {
  host.value?.updateGlobalValue(kind, index, fieldName, event.target instanceof HTMLInputElement && event.target.type === 'checkbox' ? checked(event) : value(event));
}
function updateVector(index: number, next: string): void { host.value?.updateGlobalValue('var', index, 'value', next); }
function updateColor(index: number, next: string): void { host.value?.updateGlobalColor(index, next); }
function display(index: number, fieldName: string, event: Event): void {
  host.value?.updateDisplay(index, fieldName, value(event));
}
function displayValue(index: number, fieldName: string, next: string | number): void {
  host.value?.updateDisplay(index, fieldName, next);
}
function add(kind: 'var' | 'const' | 'animate' | 'display'): void { host.value?.addProjectItem(kind); }
function remove(kind: 'var' | 'const' | 'animate' | 'display', index: number): void { host.value?.removeProjectItem(kind, index); }
function inputTarget(event: Event): HTMLTextAreaElement | null {
  return event.target instanceof HTMLTextAreaElement ? event.target : null;
}
function expressionInput(index: number, event: Event): void {
  const target = inputTarget(event);
  if (target) host.value?.onProjectExpressionInput(index, target.value, target);
}
function expressionCommit(index: number, event: Event): void {
  const target = inputTarget(event);
  if (target) host.value?.onProjectExpressionCommit(index, target.value, target);
}
function scaleValue(config: ScaleState, fieldName: keyof ScaleState): number {
  return Number(config[fieldName]) || 0;
}
onMounted(() => { void nextTick(() => host.value?.syncProjectInspector()); });
onBeforeUnmount(() => { if (host.value) disconnectCompositionProject(host.value); });
</script>

<template>
  <section ref="root" class="project-inspector">
    <template v-if="model && host">
      <div class="section-block">
        <div class="section-title">项目设置</div>
        <div class="grid2">
          <label class="field"><span>项目名称</span><input class="input" :value="model.projectName" placeholder="NewComposition" data-pf="projectName" @input="field('projectName', $event)" /></label>
          <label class="field"><span>类型</span><CustomSelect class="input" :model-value="model.compositionType" data-pf="compositionType" @change="field('compositionType', $event)"><option value="particle">ParticleComposition</option><option value="sequenced">SequencedParticleComposition</option></CustomSelect></label>
          <label class="field"><span>包名</span><input class="input" :value="model.packageName" data-pf="packageName" @input="field('packageName', $event)" /></label>
          <label class="field"><span>映射</span><CustomSelect class="input" :model-value="model.mapping" data-pf="mapping" @change="field('mapping', $event)"><option value="yarn">Yarn (Fabric)</option><option value="mojmap">Mojang / Mojmap</option></CustomSelect></label>
          <label class="field"><span>消散延迟 (tick)</span><NumericInput data-pf="disabledInterval" :model-value="model.disabledInterval" integer min="0" step="1" @commit="numericField('disabledInterval', $event)" /></label>
          <label class="field"><span>播放时长 (tick, 不含消散)</span><NumericInput data-pf="previewPlayTicks" :model-value="model.previewPlayTicks" integer min="1" step="1" @commit="numericField('previewPlayTicks', $event)" /></label>
          <label class="field"><span>是否开启移除状态设置</span><span class="chk"><input type="checkbox" :checked="model.enableRemoveStatusOverride" @change="field('enableRemoveStatusOverride', $event)" />开启</span></label>
          <label class="field"><span>GPU 粒子</span><span class="chk"><input id="chkGlobalCParticle" type="checkbox" data-pf="useCParticle" :checked="model.useCParticle" @change="field('useCParticle', $event)" />全局使用 CParticle</span></label>
        </div>
        <div class="subgroup">
          <div class="subgroup-title">生成前轴向</div>
          <label class="field"><span>轴向</span><input class="input expr-input" :value="model.compositionAxisExpr" data-axis-field="axisExpr" @input="axis('axisExpr', $event)" /></label>
          <CustomSelect class="input" :model-value="model.compositionAxisPreset" data-axis-field="axisPreset" @change="axis('axisPreset', $event)"><option value="">选择预设或全局变量</option><option v-for="item in presets" :key="item" :value="item">{{ item }}</option></CustomSelect>
        </div>
        <div class="subgroup">
          <div class="subgroup-title">缩放助手（可选）</div>
          <div class="grid3">
            <label class="field"><span>缩放助手</span><CustomSelect class="input" :model-value="model.projectScale.type" data-project-scale-field="type" @change="scale('type', value($event))"><option value="none">不使用</option><option value="linear">loadScaleValue</option><option value="bezier">loadScaleHelperBezierValue</option></CustomSelect></label>
            <label class="field"><span>运行模式</span><CustomSelect class="input" :model-value="model.projectScale.runMode" data-project-scale-field="runMode" @change="scale('runMode', value($event))"><option value="auto">自动（系统调用）</option><option value="manual">手动（表达式调用）</option></CustomSelect></label>
            <div class="mini-note">仅可添加一个缩放助手</div>
          </div>
          <template v-if="model.projectScale.type !== 'none'">
            <div class="grid3"><label class="chk"><input type="checkbox" :checked="model.projectScale.reversedOnDisable" @change="scale('reversedOnDisable', checked($event))" /><span>消散时回缩</span></label></div>
            <div class="grid3">
              <label class="field"><span>起始缩放</span><NumericInput :model-value="model.projectScale.min" :step="0.01" @commit="scale('min', $event)" /></label>
              <label class="field"><span>结束缩放</span><NumericInput :model-value="model.projectScale.max" :step="0.01" @commit="scale('max', $event)" /></label>
              <label class="field"><span>缩放时长 (tick)</span><NumericInput :model-value="model.projectScale.tick" data-project-scale-field="tick" integer min="1" step="1" @commit="scale('tick', $event)" /></label>
            </div>
            <div v-if="model.projectScale.type === 'bezier'" class="grid2">
              <label class="field"><span>起始曲线 RelativeLocation(x,y,z)</span><VectorInput type="RelativeLocation" :model-value="`RelativeLocation(${scaleValue(model.projectScale, 'c1x')}, ${scaleValue(model.projectScale, 'c1y')}, ${scaleValue(model.projectScale, 'c1z')})`" @update:model-value="scale('c1', $event)" /></label>
              <label class="field"><span>结束曲线 RelativeLocation(x,y,z)</span><VectorInput type="RelativeLocation" :model-value="`RelativeLocation(${scaleValue(model.projectScale, 'c2x')}, ${scaleValue(model.projectScale, 'c2y')}, ${scaleValue(model.projectScale, 'c2z')})`" @update:model-value="scale('c2', $event)" /></label>
            </div>
            <div class="list-tools"><button class="btn small" data-act="open-project-bezier-tool" @click="host.openProjectBezier()">打开 Bezier 工具</button><button class="btn small" data-act="copy-project-bezier-params" @click="host.copyProjectBezier()">复制参数</button><button class="btn small" data-act="paste-project-bezier-params" @click="host.pasteProjectBezier()">从剪贴板粘贴</button></div>
          </template>
        </div>
        <div class="subgroup">
          <div class="subgroup-title">透明度助手（仅项目层）</div>
          <div class="grid3">
            <label class="field"><span>Alpha Helper</span><CustomSelect class="input" :model-value="model.projectAlpha.type" data-project-alpha-field="type" @change="alpha('type', value($event))"><option value="none">不使用</option><option value="alpha">CompositionAlphaHelper</option></CustomSelect></label>
            <label class="field"><span>运行模式</span><CustomSelect class="input" :model-value="model.projectAlpha.runMode" data-project-alpha-field="runMode" @change="alpha('runMode', value($event))"><option value="auto">自动（系统调用）</option><option value="manual">手动（表达式调用）</option></CustomSelect></label>
            <label class="chk"><input type="checkbox" :checked="model.projectAlpha.startMax" @change="alpha('startMax', checked($event))" />最大开始</label>
          </div>
          <div v-if="model.projectAlpha.type !== 'none'" class="grid3"><label class="chk"><input type="checkbox" data-project-alpha-field="decreaseOnDisable" :checked="model.projectAlpha.decreaseOnDisable" @change="alpha('decreaseOnDisable', checked($event))" />消散时变淡</label><label class="field"><span>最小不透明度</span><NumericInput :model-value="model.projectAlpha.min" data-project-alpha-field="min" min="0" max="1" @commit="alpha('min', $event)" /></label><label class="field"><span>最大不透明度</span><NumericInput :model-value="model.projectAlpha.max" data-project-alpha-field="max" min="0" max="1" @commit="alpha('max', $event)" /></label><label class="field"><span>不透明时长 (tick)</span><NumericInput :model-value="model.projectAlpha.tick" data-project-alpha-field="tick" integer min="1" @commit="alpha('tick', $event)" /></label></div>
        </div>
      </div>
      <div class="section-block"><div class="section-title">项目变量</div><div class="list-tools"><button class="btn small primary" data-act="add-global-var" @click="add('var')">添加变量</button></div><div class="kv-list">
        <div v-for="(item, index) in model.globalVars" :key="`var-${index}`" class="kv-row grid-var" :class="{ 'grid-var-vector': item.type === 'Vec3' || item.type === 'RelativeLocation' || item.type === 'Vector3f' }">
          <div class="grid2"><input class="input" :data-var-idx="index" data-var-field="name" :value="item.name" @input="global('var', index, 'name', $event)" /><CustomSelect class="input" :model-value="item.type" :data-var-idx="index" data-var-field="type" @change="global('var', index, 'type', $event)"><option v-for="type in types" :key="type" :value="type">{{ type === 'Vec3' ? model.mappingVec3Type : type }}</option></CustomSelect></div>
          <VectorInput v-if="['Vec3','RelativeLocation','Vector3f'].includes(item.type)" :type="item.type" :color-mode="item.type === 'Vector3f'" :model-value="item.value" :data-var-idx="index" data-var-field="value" @update:model-value="updateVector(index, $event)" @commit="updateVector(index, $event)" />
          <input v-else class="input expr-input" :data-var-idx="index" data-var-field="value" :value="item.value" @input="global('var', index, 'value', $event)" />
          <div class="row-actions"><label class="chk"><input type="checkbox" :data-var-idx="index" data-var-field="codec" :checked="item.codec" @change="global('var', index, 'codec', $event)" />@CodecField</label><label class="chk"><input type="checkbox" :data-var-idx="index" data-var-field="mutable" :checked="item.mutable" @change="global('var', index, 'mutable', $event)" />var</label><button class="btn small" data-act="remove-global-var" :data-idx="index" @click="remove('var', index)">删除</button></div>
        </div>
      </div></div>
      <div class="section-block"><div class="section-title">项目常量</div><div class="list-tools"><button class="btn small primary" data-act="add-global-const" @click="add('const')">添加常量</button></div><div class="kv-list"><div v-for="(item, index) in model.globalConsts" :key="`const-${index}`" class="kv-row grid-const"><input class="input" :data-const-idx="index" data-const-field="name" :value="item.name" @input="global('const', index, 'name', $event)" /><CustomSelect class="input" :model-value="item.type" :data-const-idx="index" data-const-field="type" @change="global('const', index, 'type', $event)"><option v-for="type in types" :key="type" :value="type">{{ type }}</option></CustomSelect><input class="input expr-input" :data-const-idx="index" data-const-field="value" :value="item.value" @input="global('const', index, 'value', $event)" /><button class="btn small" data-act="remove-global-const" :data-idx="index" @click="remove('const', index)">删除</button></div></div></div>
      <Teleport to="#compositionBehaviorSection">
      <TickActionEditor title="根组合显示行为" :model-value="model.tickActions" :variables="model.globalVars" :constants="model.globalConsts"
        :sequenced="model.compositionType === 'sequenced'" allow-composition @update:model-value="host.updateTickActions($event)">
        <template #entry>
          <div v-if="model.compositionType === 'sequenced' && model.compositionAnimates.length" class="section-block"><div class="section-title">旧版生长动画</div><div class="kv-list"><div v-for="(item,index) in model.compositionAnimates" :key="`animate-${index}`" class="kv-row grid-animate"><NumericInput :model-value="item.count" integer min="1" :data-comp-animate-idx="index" data-comp-animate-field="count" @commit="host.updateAnimate(index, 'count', $event)" /><input class="input expr-input" :data-comp-animate-idx="index" data-comp-animate-field="condition" :value="item.condition" placeholder="条件表达式" @input="host.updateAnimate(index, 'condition', value($event))" /><button class="btn small" data-act="remove-comp-animate" :data-idx="index" @click="remove('animate', index)">删除</button></div></div></div>
          <div v-if="model.displayActions.length" class="kv-list">
            <div class="section-title">旧版显示动作</div>
            <button v-if="migratedDisplay.length" class="btn small" type="button" @click="migrateDisplay">转换为流程块</button>
            <div v-for="(item,index) in model.displayActions" :key="`display-${index}`" class="kv-row display-row">
              <div class="grid2">
                <CustomSelect class="input" :data-display-idx="index" data-display-field="type" :model-value="item.type" @change="display(index, 'type', $event)">
                  <option v-for="entry in displayTypes" :key="entry[0]" :value="entry[0]">{{ entry[1] }}</option>
                </CustomSelect>
                <button class="btn small" data-act="remove-display-action" :data-idx="index" @click="remove('display', index)">删除</button>
              </div>
              <label v-if="item.type === 'rotateToPoint' || item.type === 'rotateToWithAngle'" class="field">
                <span>to</span><input class="input expr-input" :data-display-idx="index" data-display-field="toExpr" :value="item.toExpr" @input="display(index, 'toExpr', $event)" />
              </label>
              <div v-if="item.type === 'rotateAsAxis' || item.type === 'rotateToWithAngle'" class="grid2">
                <CustomSelect class="input" :data-display-idx="index" data-display-field="angleMode" :model-value="item.angleMode" @change="display(index, 'angleMode', $event)">
                  <option value="numeric">角度输入</option><option value="expr">表达式</option>
                </CustomSelect>
                <template v-if="item.angleMode === 'expr'">
                  <CustomSelect class="input expr-input" :data-display-idx="index" data-display-field="angleExprPreset" :model-value="item.angleExprPreset" @change="display(index, 'angleExprPreset', $event)">
                    <option v-for="preset in anglePresets" :key="preset" :value="preset">{{ preset }}</option>
                  </CustomSelect>
                  <input class="input expr-input" :data-display-idx="index" data-display-field="angleExpr" :value="item.angleExpr" @input="display(index, 'angleExpr', $event)" />
                </template>
                <template v-else>
                  <NumericInput :model-value="item.angleValue" :data-display-idx="index" data-display-field="angleValue" :step="0.01" @commit="displayValue(index, 'angleValue', $event)" />
                  <CustomSelect class="input" :data-display-idx="index" data-display-field="angleUnit" :model-value="item.angleUnit" @change="display(index, 'angleUnit', $event)">
                    <option value="deg">度</option><option value="rad">弧度</option>
                  </CustomSelect>
                </template>
              </div>
              <textarea v-if="item.type === 'expression'" class="input script-area expr-input" :data-display-idx="index" data-display-field="expression"
                :value="item.expression" data-code-editor="js" data-code-title="display expression" @input="expressionInput(index, $event)" @blur="expressionCommit(index, $event)" />
            </div>
          </div>
        </template>
      </TickActionEditor>
      </Teleport>
    </template>
  </section>
</template>
