<script setup>
import { computed } from 'vue';
import CollapsibleCard from './CollapsibleCard.vue';
import CustomSelect from './CustomSelect.vue';
import NumericInput from './NumericInput.vue';
import VectorInput from './VectorInput.vue';
import SharedIcon from './SharedIcon.vue';
import GeneratorExpressionEditor from './GeneratorExpressionEditor.vue';
import GeneratorRespawnOverrides from './GeneratorRespawnOverrides.vue';
import { parseGeneratorVectorValue } from '../modules/generator/parameter-values.ts';
import { buildGeneratorExpressionCompletions } from '../modules/generator/expression-runtime.js';
import { createRespawnStage, createRespawnSuccessor, copyRespawnStage, collectDeathRespawnErrors, RESPAWN_CONTEXT, DEATH_RESPAWN_NOTES } from '../modules/generator/death-respawn.js';
const props = defineProps({ project: { type: Object, required: true }, fieldComponent: { type: [Object, Function], required: true }, colorComponent: { type: [Object, Function], required: true } });
const config = computed(() => props.project.deathRespawn);
const errors = computed(() => collectDeathRespawnErrors(props.project));
const completions = computed(() => buildGeneratorExpressionCompletions({ ...props.project.parameters, constants: [...props.project.parameters.constants, ...RESPAWN_CONTEXT] }));
const backends = [{ id: 'any', label: 'CPU 与 GPU' }, { id: 'cpu', label: '仅 CPU' }, { id: 'gpu', label: '仅 GPU' }];
const timings = [{ id: 'configuration', label: '配置求值：CPU 死亡 / GPU 出生' }, { id: 'death', label: 'CPU 真实死亡状态' }];
const positions = [{ id: 'death', label: '真实死亡位置' }, { id: 'offset', label: '死亡位置 + 世界空间偏移' }, { id: 'absolute', label: '固定世界坐标' }];
const vector = value => parseGeneratorVectorValue('Vec3', value);
const gpu = child => props.project.emitters.find(c => c.id === child.templateId)?.useGPU;
function addStage() { config.value.stages.push(createRespawnStage(props.project.selectedEmitterId)); }
function moveStage(index, direction) {
  const [stage] = config.value.stages.splice(index, 1);
  config.value.stages.splice(index + direction, 0, stage);
}
function duplicateChild(stage, child) { stage.successors.push(copyRespawnStage({ successors: [child] }).successors[0]); }
function positionChanged(child) { if (child.positionMode !== 'offset') child.inheritVelocity = 0; }
</script>

<template>
  <section class='death-respawn-editor'>
    <header class='death-event-heading'>
      <div>
        <span class='workspace-kicker'>DEATH EVENT</span>
        <h3>死亡事件 / 重生链</h3>
        <p class='sub'>这里配置父粒子死亡后的请求阶段与同次后继，不配置发射器的出生计划。</p>
      </div>
      <span class='chip'>ParticleDeathCommand</span>
    </header>
    <!-- 复选框无共享封装，沿用项目 check-row 与主题，是原生控件的明确例外。 -->
    <label class='check-row'><input v-model='config.enabled' type='checkbox' />启用 ParticleDeathCommand</label>
    <div v-if='config.enabled' class='respawn-content'>
      <div class='respawn-grid'>
        <label class='field'><span>maxRespawns（0 禁用重生）</span><NumericInput v-model='config.maxRespawns' integer :min='0' :step='1' aria-label='maxRespawns' /></label>
        <label class='field'><span>maxPreparedParticles</span><NumericInput v-model='config.maxPreparedParticles' integer :min='1' :step='1' aria-label='maxPreparedParticles' /></label>
      </div>
      <label class='check-row'><input v-model='config.includeManualRemoval' type='checkbox' />响应显式 CALL 删除</label>
      <p class='sub'>阶段 {{ config.stages.length }} 项；父 respawnCount 从 0 开始。缺少阶段或无匹配后继时结束，不循环。</p>
      <div v-if='errors.length' class='respawn-errors' role='alert'><p v-for='error in errors' :key='error'>{{ error }}</p></div>
      <button class='btn small' type='button' @click='addStage'><SharedIcon name='plus' />添加阶段</button>
      <CollapsibleCard v-for='(stage, index) in config.stages' :key='stage.id' class='respawn-stage' :title='`阶段 ${index + 1} · 父 respawnCount = ${index}`'>
        <template #actions>
          <button class='btn icon-tool' :disabled='index === 0' title='阶段上移' aria-label='阶段上移' @click='moveStage(index, -1)'><SharedIcon name='upload' /></button>
          <button class='btn icon-tool' :disabled='index === config.stages.length - 1' title='阶段下移' aria-label='阶段下移' @click='moveStage(index, 1)'><SharedIcon name='download' /></button>
          <button class='btn icon-tool' title='复制阶段' aria-label='复制阶段' @click='config.stages.splice(index + 1, 0, copyRespawnStage(stage))'><SharedIcon name='copy' /></button>
          <button class='btn icon-tool' title='删除阶段' aria-label='删除阶段' @click='config.stages.splice(index, 1)'><SharedIcon name='trash' /></button>
        </template>
        <p class='sub'>本次死亡同时生成 {{ stage.successors.length }} 个候选后继；匹配项的代数均为 {{ index + 1 }}。</p>
        <div v-for='(child, childIndex) in stage.successors' :key='child.id' class='successor-section'>
          <header class='successor-header'><strong>后继 {{ childIndex + 1 }}</strong><span class='sub'>{{ gpu(child) ? backends[2].label : backends[1].label }}</span>
            <button class='btn icon-tool' title='复制后继' aria-label='复制后继' @click='duplicateChild(stage, child)'><SharedIcon name='copy' /></button>
            <button class='btn icon-tool' title='删除后继' aria-label='删除后继' @click='stage.successors.splice(childIndex, 1)'><SharedIcon name='trash' /></button>
          </header>
          <label class='field'><span>后继模板</span><CustomSelect v-model='child.templateId' class='input' aria-label='后继模板'><option value=''>选择模板</option><option v-for='card in project.emitters' :key='card.id' :value='card.id'>{{ card.name }} · {{ card.useGPU ? backends[2].label : backends[1].label }}</option></CustomSelect></label>
          <label class='field'><span>适用父后端</span><CustomSelect v-model='child.parentBackend' class='input'><option v-for='item in backends' :key='item.id' :value='item.id'>{{ item.label }}</option></CustomSelect></label>
          <label class='field'><span>条件求值时机</span><CustomSelect v-model='child.conditionTiming' class='input'><option v-for='item in timings' :key='item.id' :value='item.id'>{{ item.label }}</option></CustomSelect></label>
          <GeneratorExpressionEditor v-model='child.condition' :completions='completions' placeholder='留空表示匹配；例如 parentSign == 2' />
          <label class='field'><span>出生位置</span><CustomSelect v-model='child.positionMode' class='input' @change='positionChanged(child)'><option v-for='item in positions' :key='item.id' :value='item.id'>{{ item.label }}</option></CustomSelect></label>
          <label v-if='child.positionMode !== positions[0].id' class='field'><span>{{ child.positionMode === positions[1].id ? positions[1].label : positions[2].label }}</span><VectorInput :model-value='child.position' @update:model-value='child.position = vector($event)' /></label>
          <label v-if='child.positionMode === positions[1].id' class='field'><span>真实死亡速度继承倍率</span><NumericInput v-model='child.inheritVelocity' /></label>
          <CollapsibleCard class='unframed-collapse' title='后继属性覆盖'><GeneratorRespawnOverrides :project='project' :successor='child' :field-component='fieldComponent' :color-component='colorComponent' /></CollapsibleCard>
        </div>
        <button class='btn small' @click='stage.successors.push(createRespawnSuccessor(project.selectedEmitterId))'><SharedIcon name='plus' />添加同时生成的后继</button>
      </CollapsibleCard>
      <CollapsibleCard title='执行语义与预览限制'><p v-for='note in DEATH_RESPAWN_NOTES' :key='note' class='sub'>{{ note }}</p></CollapsibleCard>
    </div>
    <CollapsibleCard title='旧项目死亡行为'>
      <p v-if='config.enabled' class='sub'>新指令优先，以下旧配置保留但不同时执行。</p>
      <fieldset :disabled='config.enabled' class='legacy-death'>
        <label class='check-row'><input v-model='project.deathBehavior.enabled' type='checkbox' />启用旧行为</label>
        <label class='field'><span>模式</span><CustomSelect v-model='project.deathBehavior.mode' :disabled='config.enabled' class='input'><option value='dissipate'>直接消散</option><option value='respawn'>重生粒子</option></CustomSelect></label>
      </fieldset>
    </CollapsibleCard>
  </section>
</template>

<style scoped>
.death-respawn-editor, .respawn-content, .successor-section { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--editor-island-pad, 12px); min-width: 0; }
.death-respawn-editor { padding: var(--editor-island-pad, 12px); }
.death-respawn-editor > .collapsible-card :deep(.collapsible-card__toggle) { flex-direction: row-reverse; justify-content: space-between; width: 100%; }
.death-respawn-editor > .collapsible-card :deep(.collapsible-card__header) { padding-inline: var(--editor-island-pad, 12px); }
.check-row > input[type='checkbox'] { margin: 0; flex: none; }
.death-respawn-editor .check-row { gap: var(--control-gap, 8px); flex-wrap: nowrap; overflow-wrap: anywhere; }
.death-respawn-editor .legacy-death { --inspector-label-width: max-content; --inspector-column-gap: var(--control-gap, 8px); gap: var(--editor-island-pad, 12px); }
.emitter-inspector-stack .death-respawn-editor .respawn-grid > label.field { display: flex; flex-direction: column; align-items: stretch; gap: 4px; }
.emitter-inspector-stack .death-respawn-editor .successor-section > label.field { align-items: center; }
.emitter-inspector-stack .death-respawn-editor :is(.legacy-death, .successor-section) > label.field > span:first-child { align-self: center; padding-block-start: 0; }
.death-respawn-editor .respawn-grid > label.field > span:first-child { padding-block-start: 0; overflow-wrap: anywhere; }
.respawn-grid :deep(.numeric-input) { margin-top: auto; width: 100%; }
.death-respawn-editor :deep(:is(.numeric-input__field, .cp-select-trigger)) { height: 34px; min-height: 34px; padding-inline-start: 10px; }
h3 { margin: 0; font-size: 14px; }
.death-event-heading { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
.death-event-heading > div { min-width: 0; }
.death-event-heading .workspace-kicker { display: block; margin-bottom: 3px; color: var(--accent); font-size: 10px; font-weight: 700; letter-spacing: 0; line-height: 1.2; }
.death-event-heading .sub { max-width: 720px; }
.respawn-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: 8px; }
.respawn-stage > :deep(.collapsible-card__header) { flex-wrap: wrap; }
.respawn-stage > :deep(.collapsible-card__header .collapsible-card__toggle) { flex: 1 1 100%; }
.respawn-stage > :deep(.collapsible-card__header .collapsible-card__title) { white-space: normal; overflow-wrap: anywhere; }
.respawn-stage > :deep(.collapsible-card__header .collapsible-card__actions) { margin-left: auto; flex-wrap: nowrap; }
.field { display: grid; gap: 4px; min-width: 0; }
.check-row, .successor-header { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.successor-section { border-top: 1px solid var(--line); padding-top: 8px; }
.successor-header strong { margin-right: auto; }
.icon-tool { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 4px; }
.sub { font-size: 12px; color: var(--muted); line-height: 1.5; margin: 4px 0; overflow-wrap: anywhere; }
.respawn-errors { color: var(--danger-text, var(--danger)); border-left: 2px solid currentColor; padding-left: 8px; }
.legacy-death { border: 0; padding: 0; margin: 0; display: grid; gap: 8px; min-width: 0; }
.unframed-collapse { border: 0; border-radius: 0; box-shadow: none; background: transparent; }
</style>
