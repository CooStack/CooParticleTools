<script setup>
import { ref } from 'vue';
const props=defineProps({label:String,height:Number,min:Number,max:Number});
const emit=defineEmits(['resize']);
const dragging=ref(null);
function resize(n){emit('resize',Math.round(Math.max(props.min,Math.min(props.max,n))));}
function start(e){
  if(e.button!==0)return;
  dragging.value={y:e.clientY,height:props.height};e.currentTarget.setPointerCapture(e.pointerId);
}
</script>
<template>
  <div class="animation-divider" role="separator" tabindex="0" aria-orientation="horizontal" :aria-label="label"
    :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="height"
    @pointerdown.prevent="start" @pointermove="dragging&&resize(dragging.height+dragging.y-$event.clientY)" @lostpointercapture="dragging=null"
    @keydown.up.prevent="resize(height+16)" @keydown.down.prevent="resize(height-16)" @keydown.home.prevent="resize(min)" @keydown.end.prevent="resize(max)"/>
</template>
<style scoped>
.animation-divider{flex:0 0 8px;cursor:row-resize;touch-action:none;background:var(--panel);border-block:1px solid var(--line);display:grid;place-items:center}
.animation-divider:after{content:'';width:40px;height:2px;background:var(--muted)}.animation-divider:hover:after,.animation-divider:focus-visible:after{background:var(--accent)}
</style>
