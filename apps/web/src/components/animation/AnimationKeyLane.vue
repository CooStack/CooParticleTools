<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import { canCurve, controlValues, defaultHandles, firstKey, initialFor, keysFor, segments, vectorTypes } from '../../modules/animation/keyframes.js';
const props=defineProps({variable:Object,axis:String,end:Number,selected:Array});
const emit=defineEmits(['select','add','shift','seek','remove','marquee','menu']);
const plot=ref(null),drag=ref(null);
const keys=computed(()=>keysFor(props.variable,props.axis));
const first=computed(()=>firstKey(props.variable,props.axis));
const progress=computed(()=>!props.axis && vectorTypes.includes(props.variable.type));
const numeric=computed(()=>canCurve(props.variable));
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const range=computed(()=>{
  if(progress.value)return [0,1];
  const controls=segments(props.variable,props.axis).flatMap(({a,b})=>b.interpolation==='bezier'?controlValues(b,Number(a.value),Number(b.value)):[]);
  const values=[initialFor(props.variable,props.axis),...keys.value.map(k=>k.value),...controls].map(Number).filter(Number.isFinite);
  return [Math.min(0,...values),Math.max(1,...values)];
});
const bounds=computed(()=>drag.value?.bounds||range.value);
const x=t=>100*t/props.end;
const y=n=>numeric.value?84-68*(Number(n)-bounds.value[0])/(bounds.value[1]-bounds.value[0]):50;
const pointY=k=>y(progress.value?(k===first.value?0:1):k.value);
const graph=computed(()=>segments(props.variable,props.axis).map(({a,b})=>{
  const x0=x(a.tick),x3=x(b.tick),y0=y(progress.value?0:a.value),y3=pointY(b);
  const h=b.handles||defaultHandles;
  const control=controlValues(b,progress.value?0:Number(a.value),progress.value?1:Number(b.value));
  const xy=i=>[x0+(x3-x0)*h[i],y(control[i/2])];
  const [p,q]=[xy(0),xy(2)],start=`M ${x0} ${y0}`;
  const d=b.interpolation==='bezier'?`${start} C ${p} ${q} ${x3} ${y3}`:
    b.interpolation==='linear'?`${start} L ${x3} ${y3}`:`${start} H ${x3} V ${y3}`;
  return {a,b,p,q,x0,y0,x3,y3,d};
}));
const flat=computed(()=>{
  const startY=y(progress.value?0:initialFor(props.variable,props.axis));
  const last=graph.value.at(-1);
  return last?[`M 0 ${startY} H ${x(first.value.tick)}`,`M ${last.x3} ${last.y3} H 100`]:[`M 0 ${startY} H 100`];
});
const handles=computed(()=>graph.value.filter(g=>g.b.interpolation==='bezier' && props.selected.includes(g.b.id) && g.b.tick>g.a.tick));
function at(e){
  const r=plot.value.getBoundingClientRect();
  return clamp(Math.round((e.clientX-r.left)/r.width*props.end),0,props.end);
}
function start(e,k,g,i){
  if(e.button!==0)return;
  const toggle=e.shiftKey||e.ctrlKey||e.metaKey;
  if(!g)emit('select',k,toggle,toggle?false:props.selected.includes(k.id));
  if(toggle && !g)return;
  const r=plot.value.getBoundingClientRect();
  drag.value={k,g,i,tick:k.tick,startX:e.clientX,startY:e.clientY,rect:r,end:props.end,bounds:range.value};
  e.currentTarget.focus({preventScroll:true});e.currentTarget.setPointerCapture(e.pointerId);
}
function move(e){
  const d=drag.value;if(!d)return;
  if(d.g){
    const {x0,y0,x3,y3}=d.g, list=[...(d.k.handles||defaultHandles)];
    list[d.i]=clamp(((e.clientX-d.rect.left)/d.rect.width*100-x0)/(x3-x0),0,1);
    const py=(e.clientY-d.rect.top)/d.rect.height*100;
    if(progress.value)list[d.i+1]=clamp((py-y0)/(y3-y0),0,1);
    else{
      const l=Number(d.g.a.value),r=Number(d.g.b.value),[p,q]=controlValues(d.k,l,r);
      const offsets=[p-l,q-r];
      offsets[d.i/2]=d.bounds[0]+(84-py)/68*(d.bounds[1]-d.bounds[0])-(d.i?r:l);
      d.k.offsets=offsets;
    }
    d.k.handles=list;return;
  }
  const delta=Math.round((e.clientX-d.startX)/d.rect.width*d.end);
  const dy=numeric.value&&!progress.value && Math.abs(e.clientY-d.startY)>2?
    (d.startY-e.clientY)*(d.bounds[1]-d.bounds[0])/(d.rect.height*.68):0;
  emit('shift',d.k,d.tick,delta,dy);
}
let request=0,pending=null;
function queueMove(e){
  if(!drag.value)return;
  pending=e;
  if(!request)request=requestAnimationFrame(()=>{request=0;if(pending)move(pending);pending=null;});
}
function release(e){
  if(drag.value && e?.type==='pointerup' && (pending||e.clientX!==drag.value.startX||e.clientY!==drag.value.startY))move(e);
  cancelAnimationFrame(request);request=0;pending=null;drag.value=null;
}
onBeforeUnmount(release);
function stylePoint(xx,yy){return {left:`clamp(6px, ${xx}%, calc(100% - 6px))`,top:`clamp(6px, ${yy}%, calc(100% - 6px))`};}
</script>
<template>
  <div ref="plot" class="key-plot" :data-axis="axis" title="双击空白处添加关键帧 · 拖动菱形调整 · 右键查看更多" @dblclick.self="emit('add',at($event))"
    @pointerdown.self="emit('marquee',$event)" @contextmenu.prevent.stop="emit('menu',$event,null,at($event))">
    <svg v-if="numeric" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path v-for="g in graph" :key="g.b.id" :d="g.d"/><path v-for="line in flat" :key="line" :d="line"/>
      <path v-for="g in handles" :key="'t'+g.b.id" class="tangent" :d="`M ${g.x0} ${g.y0} L ${g.p} M ${g.x3} ${g.y3} L ${g.q}`"/>
    </svg>
    <template v-if="progress"><small class="percent" :style="{top:`${y(1)}%`}">100%</small><small class="percent" :style="{top:`${y(0)}%`}">0%</small></template>
    <button v-for="k in keys" :key="k.id" class="key-point" :data-key-id="k.id" :aria-pressed="selected.includes(k.id)"
      :title="`${variable.name}${axis?'.'+axis.toUpperCase():''} · ${k.tick} t · ${k.value}`" :style="stylePoint(x(k.tick),pointY(k))"
      @pointerdown.stop="start($event,k)" @pointermove.stop="queueMove" @pointerup.stop="release" @lostpointercapture.stop="release"
      @click.prevent @keydown.enter.prevent="emit('select',k,false,false)" @keydown.delete.stop.prevent="emit('remove',k)"
      @contextmenu.prevent.stop="emit('menu',$event,k,k.tick)"></button>
    <template v-for="g in handles" :key="g.b.id">
      <button v-for="(pt,i) in [g.p,g.q]" :key="i" class="curve-handle" :style="stylePoint(...pt)" :title="i?'终点控制柄':'起点控制柄'"
        @pointerdown.stop="start($event,g.b,g,i*2)" @pointermove.stop="queueMove" @pointerup.stop="release" @lostpointercapture.stop="release"></button>
    </template>
  </div>
</template>
<style scoped>
.key-plot{height:100%;position:relative;touch-action:none;user-select:none;cursor:crosshair}
.key-plot svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;stroke:var(--curve,var(--accent));stroke-width:1.5;fill:none}
.key-plot[data-axis=y]{--curve:var(--success,var(--accent))}.key-plot[data-axis=z]{--curve:var(--warning,var(--accent))}
.key-plot path{vector-effect:non-scaling-stroke}.tangent{stroke:var(--muted);stroke-dasharray:3 2}
.animation-editor .key-plot :is(.key-point,.curve-handle){display:block;position:absolute;transform:translate(-50%,-50%) rotate(45deg);width:10px;height:10px;min-height:0;padding:0;border-radius:0;border:1px solid var(--curve,var(--accent));background:var(--panel);cursor:move}
.animation-editor .key-plot .key-point[aria-pressed=true]{background:var(--curve,var(--accent))}
@media(prefers-reduced-motion:no-preference){
  .key-point[aria-pressed=true]{animation:key-selected var(--ui-motion-fold,220ms) ease-out}
  @keyframes key-selected{from{box-shadow:0 0 0 5px color-mix(in srgb,var(--curve,var(--accent)) 35%,transparent)}}
}
.animation-editor .key-plot .curve-handle{transform:translate(-50%,-50%);border-radius:50%;background:var(--text);width:8px;height:8px}
.percent{position:absolute;pointer-events:none;left:4px;transform:translateY(-50%);font:10px/1 monospace;color:var(--muted)}
</style>
