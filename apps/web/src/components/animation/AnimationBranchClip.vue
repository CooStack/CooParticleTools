<script setup>
import SharedIcon from '../SharedIcon.vue';
defineProps({branch:Object,duration:Number,closed:Boolean});
defineEmits(['move','fold','trim']);
</script>
<template>
  <div class="branch-span" :data-summary="branch.id" :title="`${branch.name} · 拖动分支`" @pointerdown.stop="$emit('move',$event)" @dblclick="$emit('fold')">
    <button :title="closed?'展开嵌套片段':'收起嵌套片段'" :aria-expanded="!closed" @pointerdown.stop @click.stop="$emit('fold')" @dblclick.stop><SharedIcon name="chevron-right" :style="{transform:closed?'none':'rotate(90deg)'}"/></button>
    <span>{{ branch.condition?'◇ ':'' }}{{ branch.name }} · {{ closed?'':'0 : ' }}{{ Number.isFinite(duration)?duration:'∞' }} t</span>
    <i title="裁剪分支结束时间" @pointerdown.stop="$emit('trim',$event)"></i>
  </div>
</template>
<style scoped>
.branch-span{position:absolute;height:26px;display:flex;align-items:center;border:1px solid var(--branch-color);border-radius:var(--radius3);background:color-mix(in srgb,var(--branch-color) 28%,var(--panel));cursor:grab;user-select:none;touch-action:none;overflow:hidden;box-sizing:border-box}.branch-span.active{outline:1px solid var(--text);outline-offset:-2px}.branch-span:active{cursor:grabbing}.branch-span span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.animation-editor .branch-span button{min-height:0;border:0;padding:0;background:transparent}.branch-span i{width:9px;flex:none;height:100%;border-right:3px double var(--accent);cursor:ew-resize;touch-action:none}
</style>
