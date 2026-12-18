<script setup>
import NumericInput from '../NumericInput.vue';
import CustomSelect from '../CustomSelect.vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import SharedIcon from '../SharedIcon.vue';
import AnimationValue from './AnimationValue.vue';
import AnimationVariableFields from './AnimationVariableFields.vue';
import { id, defaultValue, newAnimationVariable, nextVariableName, syncsVariable } from '../../modules/animation/score.js';
const props = defineProps({ project:Object, clip:Object, fields:Array, selectedKeys:Array, pointTarget:Object });
const emit=defineEmits(['add-key','remove-keys','edit-key','interpolate','clear-selection','new-variable','select-point','select-variable']);
const fieldEvents=Object.fromEntries(['add-key','remove-keys','edit-key','interpolate','select-point','select-variable'].map(name=>[name,(...args)=>emit(name,...args)]));
function deleteVariable(v){props.project.variables.splice(props.project.variables.indexOf(v),1);emit('clear-selection');}
function target(w,name) { const f=props.fields.find(f=>f.name===name); w.target=name; w.type=f.type; w.value=defaultValue(f.type); }
function serverOnly(target){
  const field=props.fields.find(f=>f.name===target);
  return props.project.playSide!=='client' && field && !syncsVariable(props.project.assets.find(a=>a.id===props.clip.asset),field);
}
function addWrite() {
  const f=props.fields.find(f=>f.mutable!==false) || props.fields[0];
  props.clip.writes.push({id:id(), target:f.name,type:f.type,mode:'initial',tick:0,until:null,driver:'',value:defaultValue(f.type)});
}
</script>
<template>
  <aside data-animation-panel="variables">
  <CollapsibleCard title="动画变量">
    <template #actions><button title="新增动画变量" @click="project.variables.push(newAnimationVariable(nextVariableName(project.variables)))"><SharedIcon name="plus"/></button></template>
    <AnimationVariableFields v-for="v in project.variables.filter(v=>!v.owner)" :key="v.id" :v="v" :selected-keys="selectedKeys" :point-target="pointTarget" v-on="fieldEvents" @delete-variable="deleteVariable"/>
  </CollapsibleCard>
  </aside>
  <aside data-animation-panel="bindings">
  <CollapsibleCard v-if="clip" :title="`${clip.name} · 变量集`">
    <template #actions><button title="创建变量" @click="emit('new-variable',clip.id)"><SharedIcon name="plus"/></button></template>
    <AnimationVariableFields v-for="v in project.variables.filter(v=>v.owner===clip.id)" :key="v.id" :v="v" :selected-keys="selectedKeys" :point-target="pointTarget" v-on="fieldEvents" @delete-variable="deleteVariable"/>
  </CollapsibleCard>
  <CollapsibleCard v-if="clip" title="实例变量">
    <template #actions><button title="新增赋值轨道" :disabled="!fields.length" @click="addWrite"><SharedIcon name="plus"/></button></template>
    <div v-for="(w,i) in clip.writes" :key="w.id" class="animation-group">
      <label>目标<CustomSelect :model-value="w.target" @update:model-value="target(w,$event)">
        <option v-if="!fields.some(f=>f.name===w.target)" :value="w.target">{{ w.target }}（缺失）</option>
        <option v-for="f in fields" :key="f.name" :value="f.name">{{ f.name }} · {{ f.type }}{{ f.mutable===false?'（只读）':'' }}</option>
      </CustomSelect></label>
      <small v-if="serverOnly(w.target)">{{ clip.name }} · {{ w.target }}：仅服务端赋值，源变量未启用 Codec 同步。</small>
      <label>写入方式<CustomSelect v-model="w.mode"><option value="initial">出场前</option><option value="key">指定 tick</option><option value="drive">持续驱动</option></CustomSelect></label>
      <label v-if="w.mode!=='initial'">实例 tick<NumericInput integer :step="1" :model-value="w.tick" @update:model-value="w.tick=Number($event)"/></label>
      <template v-if="w.mode==='drive'">
        <label>驱动变量<CustomSelect v-model="w.driver"><option value="">选择变量</option><option v-for="v in project.variables.filter(v=>!v.owner||v.owner===clip.id)" :key="v.id" :value="v.id">{{ v.name }} · {{ v.type }}</option>
          <option v-for="c in project.clips.filter(c=>c.publicState)" :key="c.id" :value="'state:'+c.id">{{ c.name }} · {{ c.id.slice(0,6) }} · 运行中</option></CustomSelect></label>
        <label>最后写入 tick<NumericInput integer :step="1" placeholder="直至停止" :model-value="w.until??''" @update:model-value="w.until=$event===''?null:Number($event)"/></label>
      </template><label v-else>值<AnimationValue v-model="w.value" :type="w.type"/></label>
      <button title="删除赋值轨道" @click="clip.writes.splice(i,1)"><SharedIcon name="trash"/></button>
    </div>
  </CollapsibleCard>
  <small v-else>未选择实例</small>
  </aside>
</template>
