<script setup>
import { computed } from 'vue';
import NumericInput from '../NumericInput.vue';
import CustomSelect from '../CustomSelect.vue';
import SharedIcon from '../SharedIcon.vue';
import AnimationValue from './AnimationValue.vue';
import AnimationPointValue from './AnimationPointValue.vue';
import { defaultValue, valueTypes } from '../../modules/animation/score.js';
import { lanesFor, keysFor, vectorTypes, canCurve, firstKey, setCurveMode, spatialSegment, spatialControls, setSpatialControl, setVariableDefault, variableAt } from '../../modules/animation/keyframes.js';
import { formatGeneratorVectorValue, parseGeneratorVectorLiteral } from '../../modules/generator/bindings.js';
const props=defineProps({v:Object,selectedKeys:Array,pointTarget:Object});
const emit=defineEmits(['add-key','remove-keys','edit-key','interpolate','delete-variable','select-point','select-variable']);
const pointType=computed(()=>vectorTypes.includes(props.v.type));
const defaultPoint=computed(()=>variableAt(props.v,0));
const activePoint=(keyId,part='')=>props.pointTarget?.id===props.v.id && props.pointTarget.keyId===keyId && (props.pointTarget.part||'')===part;
const selected=computed(()=>lanesFor(props.v).flatMap(axis=>keysFor(props.v,axis).filter(k=>props.selectedKeys.includes(k.id)).map(k=>({axis,k}))));
const hasIncoming=computed(()=>selected.value.some(({axis,k})=>k!==firstKey(props.v,axis)));
const keyHint=computed(()=>{
  if(props.v.external)return '值由外部传入。切回关键帧动画，原有的帧仍会保留。';
  if(hasIncoming.value && canCurve(props.v))return '到达插值决定上一帧如何过渡到选中帧。选「保持」会在到达时直接切换。';
  if(props.v.curveMode==='axes')return '在时间线 X、Y、Z 各轨点菱形，分别记录每个方向的值。';
  if(props.v.keys.length<2)return '移动播放头，点「关键帧」并改值。该时刻已有关键帧时直接选中。';
  return '';
});
const guide=computed(()=>{
  const key=selected.value.length===1?selected.value[0].k:null;
  const segment=key&&['linear','bezier'].includes(key.interpolation)&&spatialSegment(props.v,key.id);
  return segment?spatialControls(segment.a,segment.b):null;
});
const interpolation=computed(()=>{
  const modes=new Set(selected.value.map(({k})=>k.interpolation||'hold'));
  return modes.size===1?[...modes][0]:'';
});
function putType(type){
  const v=props.v;v.type=type;v.value=defaultValue(type);delete v.axisKeys;delete v.curveMode;
  for(const k of v.keys){k.value=defaultValue(type);delete k.handles;delete k.offsets;delete k.interpolation;delete k.spatialHandles;}
  emit('select-variable',v);
}
function putExternal(value){
  const v=props.v;
  if(value==='external')v.value=defaultPoint.value;
  v.external=value==='external';
  emit('select-variable',props.v);
}
</script>
<template>
  <div class="animation-group" :data-variable="v.id" @focusin="emit('select-variable',v,true)" @click.self="emit('select-variable',v,true)">
    <label>名称<input class="input" v-model="v.name"></label>
    <label>类型<CustomSelect :model-value="v.type" @update:model-value="putType"><option v-for="t in valueTypes" :key="t">{{ t }}</option></CustomSelect></label>
    <label>来源<CustomSelect :model-value="v.external?'external':'timeline'" @update:model-value="putExternal"><option value="timeline">关键帧动画</option><option value="external">外部参数</option></CustomSelect></label>
    <AnimationPointValue v-if="pointType" label="默认值" title="在 3D 视口移动默认值" :type="v.type" :value="defaultPoint" :active="activePoint()" @update:value="setVariableDefault(v,$event)" @move="emit('select-point',v)"/>
    <label v-else>默认值<AnimationValue :type="v.type" :model-value="defaultPoint" @update:model-value="setVariableDefault(v,$event)"/></label>
    <label v-if="pointType&&!v.external">曲线模式<CustomSelect :model-value="v.curveMode||'shared'" @update:model-value="setCurveMode(v,$event);emit('select-variable',v)"><option value="shared">共享进度 A → B</option><option value="axes">XYZ 独立曲线</option><option value="space">空间贝塞尔</option></CustomSelect></label>
    <small v-if="keyHint" class="edit-hint">{{ keyHint }}</small>
    <template v-if="selected.length">
      <label v-if="canCurve(v)&&hasIncoming">到达插值<CustomSelect :model-value="interpolation" @update:model-value="emit('interpolate',$event)">
        <option disabled value="">混合</option><option value="hold">保持</option><option value="linear">{{v.curveMode==='space'?'线性进度':'线性'}}</option><option value="bezier">{{v.curveMode==='space'?'贝塞尔缓动':'贝塞尔'}}</option></CustomSelect></label>
      <small v-if="selectedKeys.length>1">已选 {{ selectedKeys.length }} 个关键帧</small>
    </template>
    <div v-for="{k,axis} in selected" :key="k.id" class="animation-key-fields edit-feedback">
      <label>关键帧 tick<NumericInput integer :step="1" :min="0" :model-value="k.tick" @update:model-value="emit('edit-key',v,k.id,Number($event),k.value)"/></label>
      <AnimationPointValue v-if="pointType" :label="axis?axis.toUpperCase()+' 值':'值'" title="在 3D 视口移动关键帧"
        :type="v.type" :axis="axis" :value="k.value" :active="activePoint(k.id)" @update:value="k.value=$event" @move="emit('select-point',v,k)"/>
      <label v-else>值<AnimationValue :type="v.type" v-model="k.value"/></label>
      <template v-if="guide">
        <AnimationPointValue v-for="(part,i) in ['outgoing','incoming']" :key="part" :label="i?'到达控制点':'出发控制点'"
          :title="i?'在 3D 视口移动到达控制点':'在 3D 视口移动出发控制点'" type="Vec3"
          :value="formatGeneratorVectorValue('Vec3',guide[i+1])" :active="activePoint(k.id,part)"
          @move="emit('select-point',v,k,part)" @update:value="setSpatialControl(v,k.id,part,parseGeneratorVectorLiteral($event))"/>
      </template>
    </div>
    <button v-if="selected.length" title="移除选中关键帧" aria-label="移除选中关键帧" @click="emit('remove-keys')"><SharedIcon name="coo-keyframe-remove"/></button>
    <div class="actions"><button v-if="!v.external" title="在播放头添加关键帧" @click="emit('add-key',v)"><SharedIcon name="coo-keyframe-add"/>关键帧</button>
      <button :title="v.owner?'移除实例变量':'移除动画变量'" @click="emit('delete-variable',v)"><SharedIcon name="trash"/></button></div>
  </div>
</template>
