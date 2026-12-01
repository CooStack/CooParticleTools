<script setup>
import NumericInput from './NumericInput.vue';
import VectorInput from './VectorInput.vue';
import CustomSelect from './CustomSelect.vue';
import LifecycleCurveEditor from './LifecycleCurveEditor.vue';
import GeneratorParticleRenderFields from './GeneratorParticleRenderFields.vue';
import { parseGeneratorVectorValue } from '../modules/generator/parameter-values.ts';
import { BILLBOARD_MODES, EFFECT_OPTIONS, TEXTURE_SHEET_OPTIONS } from '../modules/generator/defaults.js';
defineProps({ card: { type: Object, required: true }, project: { type: Object, required: true },
  fieldComponent: { type: [Object, Function], required: true }, colorComponent: { type: [Object, Function], required: true },
  compact: { type: Boolean, default: false } });
const numericFields = [
  { path: 'particle.lifeMin', label: '最短寿命 Tick', type: 'int' },
  { path: 'particle.lifeMax', label: '最长寿命 Tick', type: 'int' },
  { path: 'particle.sizeMin', label: '最小大小', min: 0 },
  { path: 'particle.sizeMax', label: '最大大小', min: 0 },
  { path: 'particle.visibleRange', label: '可见距离', type: 'float', min: 0 },
  { path: 'render.alpha', label: '不透明度 %', min: 0, max: 100, compact: true },
  { path: 'render.light', label: '亮度', type: 'int', min: -1, max: 15, compact: true },
  { path: 'render.roll', label: '滚转角 °' }, { path: 'render.yaw', label: '偏航角 °' },
  { path: 'render.pitch', label: '俯仰角 °' }, { path: 'render.baseScale.x', label: '宽度倍率', type: 'float', min: 0 },
  { path: 'render.baseScale.y', label: '高度倍率', type: 'float', min: 0 },
  { path: 'render.speedLimit', label: '速度上限', min: 0 }
];
const vector = value => parseGeneratorVectorValue('Vec3', value);
const curves = [{ key: 'opacity', label: '不透明度曲线' }, { key: 'color', label: '颜色曲线' }];
const effectAutocompleteOptions = EFFECT_OPTIONS.map(item => ({ value: item.className, label: item.label }));
</script>

<template>
  <div class='template-fields'>
    <div class='template-grid'>
      <component :is='fieldComponent' v-for='field in numericFields.filter(f => !compact || f.compact)'
        :key='field.path' :card='card' :path='field.path' :label='field.label' :value-type='field.type' :min='field.min' :max='field.max' />
    </div>
    <template v-if='!compact'>
      <label class='field'><span>模板初速度（方块 / tick）</span><VectorInput :model-value='card.particle.velocity' @update:model-value='card.particle.velocity = vector($event)' /></label>
      <component :is='colorComponent' :card='card' path='particle.colorStart' label='起始颜色' />
      <label class='check-row'><input v-model='card.particle.colorGradientEnabled' type='checkbox' />颜色渐变</label>
      <component :is='colorComponent' v-if='card.particle.colorGradientEnabled' :card='card' path='particle.colorEnd' label='最终颜色' />
      <component :is='fieldComponent' :card='card' path='render.effectClass' label='Effect' value-type='none' input-type='text' :autocomplete-options='effectAutocompleteOptions' />
      <label class='field'><span>RenderType</span><CustomSelect v-model='card.render.textureSheet' class='input'><option v-for='item in TEXTURE_SHEET_OPTIONS' :key='item.id' :value='item.id'>{{ item.label }}</option></CustomSelect></label>
      <label class='field'><span>相机模式</span><CustomSelect v-model='card.render.billboardMode' class='input'><option v-for='item in BILLBOARD_MODES' :key='item.id' :value='item.id'>{{ item.label }}</option></CustomSelect></label>
      <GeneratorParticleRenderFields :render="card.render" />
      <label class='field'><span>法线轴</span><VectorInput :model-value='card.render.axis' @update:model-value='card.render.axis = vector($event)' /></label>
      <label class='field'><span>缩放模式</span><CustomSelect v-model='card.render.scaleMode' class='input'><option value='xyz'>独立宽高</option><option value='uniform_xy'>统一大小</option></CustomSelect></label>
      <component :is='fieldComponent' v-if='!card.useGPU' :card='card' path='render.sign' label='sign' value-type='int' step='1' />
      <div v-else class='template-grid'>
        <label class='field'><span>更新模式</span><CustomSelect v-model='card.gpu.updateMode' class='input'><option value='static'>STATIC</option><option value='dynamic'>DYNAMIC</option></CustomSelect></label>
        <label class='field'><span>随机种子</span><NumericInput :model-value='card.gpu.randomSeed' integer :step='1' placeholder='自动' @update:model-value='card.gpu.randomSeed = $event === "" ? null : $event' /></label>
        <label class='field'><span>sign 逻辑标签</span><CustomSelect v-model='card.gpu.signRef' class='input'><option value=''>未设置</option><option v-for='sign in project.signs' :key='sign.id' :value='sign.id'>{{ sign.name }} = {{ sign.value }}</option></CustomSelect></label>
        <label class='field'><span>metadataFlags</span><NumericInput v-model='card.gpu.metadataFlags' integer :step='1' /></label>
        <label class='field'><span>charge</span><NumericInput :model-value='card.gpu.charge' placeholder='留空 = Float.NaN' @update:model-value='card.gpu.charge = $event === "" ? null : $event' /></label>
        <label class='field'><span>物理半径</span><NumericInput v-model='card.gpu.radius' :min='0' /></label>
        <label class='check-row'><input v-model='card.physics.collision' type='checkbox' />GPU 方块碰撞</label>
        <label class='check-row'><input v-model='card.gpu.useDataColorCurve' type='checkbox' />使用随机数据颜色曲线</label>
        <label v-for='mask in project.commandMasks' :key='mask.id' class='check-row'><input v-model='card.gpu.commandMaskRefs' :value='mask.id' type='checkbox' />{{ mask.name }}</label>
      </div>
      <template v-for='curve in curves' :key='curve.key'>
        <label class='check-row'><input v-model='card.curves[curve.key].enabled' type='checkbox' />{{ curve.label }}</label>
        <LifecycleCurveEditor v-if='card.curves[curve.key].enabled' :curve='card.curves[curve.key]' :title='curve.label' />
      </template>
      <label class='check-row'><input v-model='card.curves.size.syncAxes' type='checkbox' />大小曲线同步宽高</label>
      <template v-for='axis in Object.keys(card.curves.size).filter(k => k.length === 1)' :key='axis'>
        <label class='check-row'><input v-model='card.curves.size[axis].enabled' type='checkbox' />大小曲线 {{ axis }}</label>
        <LifecycleCurveEditor v-if='card.curves.size[axis].enabled' :curve='card.curves.size[axis]' :title='`大小曲线 ${axis}`' />
      </template>
      <template v-if='!card.useGPU'>
        <LifecycleCurveEditor :curve='card.curves.light' title='亮度曲线' toggleable :hard-min='-1' :hard-max='15' />
        <label class='check-row'><input v-model='card.render.relativeRotation' type='checkbox' />相对初始旋转</label>
        <label class='check-row'><input v-model='card.curves.rotation.syncAxes' type='checkbox' />旋转曲线同步三轴</label>
        <LifecycleCurveEditor :curve='card.curves.rotation.roll' title='滚转曲线' toggleable />
        <template v-if='card.render.billboardMode === "none" && !card.curves.rotation.syncAxes'>
          <LifecycleCurveEditor :curve='card.curves.rotation.yaw' title='偏航曲线' toggleable />
          <LifecycleCurveEditor :curve='card.curves.rotation.pitch' title='俯仰曲线' toggleable />
        </template>
      </template>
    </template>
  </div>
</template>

<style scoped>
.template-fields { display: grid; gap: var(--control-gap, 8px); min-width: 0; }
.template-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: var(--control-gap, 8px); }
.field { display: grid; gap: 4px; min-width: 0; color: var(--text); }
.check-row { display: flex; align-items: center; gap: 6px; }
</style>
