<script setup>
import { allowsUiMotion } from '../../modules/workspace/ui-motion.ts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import SharedIcon from '../SharedIcon.vue';
import AnimationFollowHandle from './AnimationFollowHandle.vue';
import { latest } from '../../modules/animation/space';
import AnimationKeyLane from './AnimationKeyLane.vue';
import AnimationTimelineMenu from './AnimationTimelineMenu.vue';
import { canCurve, lanesFor, activeKeys } from '../../modules/animation/keyframes.js';
import { colorOf } from '../../modules/animation/branch-colors.js';
import { sequenceLayout } from '../../modules/animation/sequence-layout.js';
import AnimationBranchClip from './AnimationBranchClip.vue';
import { acceptAsset, assetDragType, snapSide } from '../../modules/animation/drop.js';
import { defaultClipDuration } from '../../modules/animation/score.js';
import { snapTick } from '../../modules/animation/clip-edits.js';
const props = defineProps({ picking:Boolean, memberTracks:Array, entries:Array, branches:Array, starts:Map, finishes:Map, naturalEnds:Map, limits:Map, activeBranch:String, variables:Array, selectedKeys:Array, selectedVariableId:String, tick:Number, end:Number, selected:String, selectedClips:Array, canPaste:Boolean, branchDropBase:Function });
const emit = defineEmits(['follow-clip','pick-target','enter-members','edit-time','seek','select','select-clips','trim','toggle-play','shuttle','history','select-branch','place-clips','clip-command','reparent','add-key','select-key','select-variable','shift-keys','remove-keys','pick-keys','interpolate','trim-branch','asset-drop','new-branch','delete-branch','color','trim-path','instance-action']);
function boundTarget(entry){
  const age=props.tick-entry.start;
  const binding=age<entry.life && latest(entry.clip.bindings,age);
  return binding && !binding.sample ? binding.target : '';
}
const selectedTarget=computed(()=>{
  const entry=props.entries.find(e=>e.clip.id===props.selected);
  return entry && boundTarget(entry);
});
const menu=ref(null),marquee=ref(null),clipDrop=ref(null);
const snapping=ref(true);
function toggleSnap(){
  snapping.value=!snapping.value;
  scroll.value?.focus({preventScroll:true});
}
function instanceMenu(e,clip){
  const ids=props.selectedClips.includes(clip.id)?props.selectedClips:[clip.id];
  if(ids.length===1)emit('select',clip.id);
  menu.value={clip,ids,canPaste:props.canPaste,x:e.clientX,y:e.clientY,doc:e.target.ownerDocument};
}
function branchMenu(e){
  const hit=e.target.closest('[data-clip]'),entry=hit&&props.entries.find(entry=>entry.clip.id===hit.dataset.clip);
  if(entry)return instanceMenu(e,entry.clip);
  const owner=e.target.closest('[data-summary]')?.dataset.summary||e.target.closest('[data-branch]')?.dataset.branch||layout.value.main?.id;
  const b=props.branches.find(b=>b.id===owner);if(!b)return;
  const lane=scroll.value.querySelector('.branch-lane'),inLane=lane.contains(e.target)||e.target.closest('.ruler');
  const tick=inLane?Math.max(props.starts.get(b.id),Math.min(horizon.value,Math.round((e.clientX-lane.getBoundingClientRect().left)/scale.value))):props.tick;
  emit('select-branch',b.id);menu.value={branch:b,tick,canPaste:props.canPaste,x:e.clientX,y:e.clientY,color:colorOf(b,props.branches.indexOf(b))};
}
function keyMenu(e,v,axis,k,tick){
  const selected=k&&!props.selectedKeys.includes(k.id)?[k.id]:props.selectedKeys;
  if(k)emit('select-key',v,k,false,selected===props.selectedKeys);
  menu.value={keyMenu:true,v,axis,tick,x:e.clientX,y:e.clientY,hasSelection:selected.length>0,
    curves:props.variables.every(v=>canCurve(v)||!activeKeys(v).some(k=>selected.includes(k.id)))};
}
function closeMenu(){menu.value=null;scroll.value?.focus({preventScroll:true});}
function action(cmd,arg){
  const m=menu.value;closeMenu();
  if(cmd==='paste')emit('clip-command','paste',m.clip?.branch??m.branch.id,m.clip?props.tick:m.tick);
  else if(['cut','copy','delete'].includes(cmd)&&m.clip)emit('clip-command',cmd,m.ids);
  else if(m.clip)emit('instance-action',cmd,m.clip.id);
  else if(cmd==='child'||cmd==='sibling')emit('new-branch',cmd==='child'?m.branch.id:m.branch.parent,m.tick);
  else if(cmd==='color')emit('color',m.branch.id,arg);
  else if(cmd==='delete-branch')emit('delete-branch',m.branch.id);
  else if(cmd==='interpolate')emit('interpolate',arg);
  else if(cmd==='delete-keys')emit('remove-keys');
  else if(cmd==='add-key')emit('add-key',m.v,m.tick,m.axis);
}
const hint=ref(null);
const hintLabels={before:'插在前面',after:'接在后面',above:'上方并联',below:'下方并联','branch-end':'分支结束后',at:'放置实例'};
function snapTargets(owner,exclude=[]){
  if(!snapping.value)return [];
  return [props.tick,props.starts.get(owner),...layout.value.elements.flatMap(item=>
    item.owner===owner&&!exclude.includes(item.e.clip.id)?[item.start,item.stop]:[])];
}
function ghostTop(rect,y){
  return Math.max(1,Math.min(rect.height-23,y-rect.top-11));
}
function dropTarget(e) {
  const bar=e.target.closest('[data-clip]'), lane=e.target.closest('.branch-lane'), summary=e.target.closest('[data-summary]');
  if(!lane)return null;
  const branch=summary?.dataset.summary||e.target.closest('[data-branch]')?.dataset.branch;
  const rect=lane.getBoundingClientRect(),t=(e.clientX-rect.left)/scale.value,base=props.starts.get(branch);
  if(!Number.isFinite(base)||Math.round(t)<base)return null;
  const append=summary && props.finishes.get(branch)>props.starts.get(branch) && e.clientX>=summary.getBoundingClientRect().right-Math.min(24,summary.clientWidth*.3);
  const edge=e.target.matches('.bar > i');
  const mode=bar&&(e.shiftKey||edge)?snapSide(bar.getBoundingClientRect(),e.clientX,e.clientY):
    append&&(e.shiftKey||e.target.matches('.branch-span > i'))?'branch-end':'at';
  const entry=bar&&props.entries.find(e=>e.clip.id===bar.dataset.clip);
  const max=Math.min(2147483646-defaultClipDuration,(props.limits.get(branch)??Infinity)-1);
  if(mode==='at'&&(Math.round(t)>max||max<base))return null;
  const {start,guide}=mode==='at'?snapTick(t,defaultClipDuration,snapTargets(branch),base,max,8/scale.value)
    :{start:mode==='branch-end'?Math.min(props.finishes.get(branch),props.limits.get(branch)):
      mode==='after'?entry?.stop:entry?.start,guide:null};
  if(!Number.isFinite(start))return null;
  return {branch,clip:mode==='at'?null:bar?.dataset.clip,mode,tick:start,guide,top:ghostTop(rect,e.clientY),x:e.clientX,y:e.clientY};
}
function hoverFile(e) {
  if(props.picking||!acceptAsset(e))return;
  hint.value=dropTarget(e);
  if(!hint.value)e.dataTransfer.dropEffect='none';
}
function dropFile(e) {
  if(props.picking||!acceptAsset(e))return;
  const target=dropTarget(e);hint.value=null;
  if(target){
    scroll.value.focus({preventScroll:true});
    emit('asset-drop',e.dataTransfer.getData(assetDragType),target);
  }
}
const opened=ref(new Set());
const foldedRoot=ref(false);
const rootClosed=computed(()=>!props.picking && foldedRoot.value);
const rootDropVisible=computed(()=>!!clipDrop.value?.branch||!!clipDrop.value?.ids?.some(id=>
  props.entries.some(e=>e.clip.id===id&&e.clip.branch!==layout.value.main?.id)));
let foldAnimation;
async function resizeBranches(id) {
  const lane = scroll.value.querySelector('.branch-lane');
  const animate = lane.ownerDocument.documentElement.dataset.motion === 'full' && allowsUiMotion(lane);
  const height = animate && getComputedStyle(lane).height;
  foldAnimation?.cancel();
  if (id == null) foldedRoot.value = !foldedRoot.value;
  else fold(id);
  if (!animate) return;
  await nextTick();
  if (!lane.isConnected) return;
  foldAnimation = lane.animate([
    { height, opacity: .45 }, { height: getComputedStyle(lane).height, opacity: 1 }
  ], { duration: 280, easing: 'cubic-bezier(.2,.75,.25,1)' });
}
function fold(id) {
  if(props.picking)return;
  emit('select-branch',id);
  if(opened.value.has(id)) opened.value.delete(id); else opened.value.add(id);
}
function reveal(id){
  foldedRoot.value=false;
  const seen=new Set();
  while(id&&!seen.has(id)){
    seen.add(id);opened.value.add(id);id=props.branches.find(b=>b.id===id)?.parent;
  }
}
async function showInstance(instance){
  reveal(instance.branch);
  await nextTick();
  scroll.value?.querySelector(`[data-clip="${CSS.escape(instance.id)}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function focusTrack(){scroll.value?.focus({preventScroll:true});}
defineExpose({reveal,showInstance,instanceMenu,revealTick,snapping,toggleSnap,focusTrack});
// Reveal nested targets without changing the user's fold state.
const layout=computed(()=>sequenceLayout(props,props.picking ? new Set(props.branches.map(b=>b.id)) : opened.value));
const branchRowHeight=30;
const branchRows=computed(()=>rootClosed.value?1:layout.value.height);
// 同一行共用一条路径带，不挤占片段名称、跟随手柄和裁剪区的高度。
const rowTops=computed(()=>{
  const rows=new Set(layout.value.elements.filter(item=>item.e?.clip.localPath).map(item=>item.row));
  const tops=[0];
  for(let i=0;i<branchRows.value;i++)tops.push(tops[i]+branchRowHeight+(!rootClosed.value&&rows.has(i)?16:0));
  return tops;
});
const mainFrame=computed(()=>{
  const b=layout.value.main;
  if(!b)return null;
  const start=props.starts.get(b.id),stop=Math.min(props.finishes.get(b.id),props.end);
  return stop>start?{left:`${start*scale.value}px`,width:`${(stop-start)*scale.value}px`,height:`${rowTops.value.at(-1)}px`}:null;
});
function box(item){
  return {left:`${item.start*scale.value}px`,width:`${(item.stop-item.start)*scale.value}px`,
    top:`${rowTops.value[item.row]+2}px`,'--branch-color':colorOf(item.branch,props.branches.indexOf(item.branch))};
}
function labelMargins(item){
  return {marginLeft:`${Math.max(0,offset.value-item.start*scale.value)}px`,
    marginRight:`${Math.max(0,item.stop*scale.value-offset.value-visible.value)}px`};
}
const scroll = ref(null);
const column = 128;
const visible = ref(1);
const offset = ref(0);
const paddedEnd = computed(() => props.end + Math.max(20,Math.ceil(props.end*.15)));
const scale = ref(12);
const trackHeights = ref(new Map());
const variableTrack = (v,axis) => `${v.id}:${axis}`;
const trackHeight = key => trackHeights.value.get(key) ?? (key==='main'?branchRowHeight:62);
const branchHeight = computed(()=>trackHeight('main'));
const browseEnd = ref(0);
const horizon = computed(() => Math.max(paddedEnd.value,browseEnd.value,props.tick,visible.value/scale.value));
const width = computed(() => horizon.value * scale.value);
let observer;
onMounted(() => {
  const measure = () => { visible.value = Math.max(1, scroll.value.clientWidth - column); };
  measure();
  observer = new ResizeObserver(measure);
  observer.observe(scroll.value);
});
onBeforeUnmount(() => observer?.disconnect());
const marks = computed(() => {
  const spacing = Math.max(1, 60 / scale.value);
  const base = 10 ** Math.floor(Math.log10(spacing));
  const step = base * [1,2,5,10].find(n => n * base >= spacing);
  const first = Math.max(0, Math.floor(offset.value / scale.value / step));
  const last = Math.min(Math.floor(horizon.value / step), Math.ceil((offset.value + visible.value) / scale.value / step));
  return Array.from({ length: Math.max(0,last-first+1) }, (_,i) => (first+i)*step);
});
function extendView(left){
  const right=left+visible.value;
  if(right>width.value-1)browseEnd.value=Math.min(2147483647,Math.ceil((right+visible.value)/scale.value));
}
async function panTo(left){
  const el=scroll.value;
  if(left>el.scrollLeft)extendView(left);
  await nextTick();
  el.scrollLeft=left;
}
function onScroll(e){
  const left=e.currentTarget.scrollLeft;
  if(left>offset.value)extendView(left);
  offset.value=left;
}
async function zoom(factor, anchor) {
  const el = scroll.value;
  const tick = (el.scrollLeft + anchor) / scale.value;
  scale.value = Math.max(Math.min(.05,visible.value/paddedEnd.value),Math.min(96,scale.value * factor));
  await nextTick();
  el.scrollLeft = tick * scale.value - anchor;
}
async function wheel(e) {
  if (drag || editingPointer!==null) return;
  const el = scroll.value;
  const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? (e.shiftKey ? el.clientHeight : visible.value) : 1;
  const factor = Math.exp(-Math.max(-500,Math.min(500,delta*unit))*0.002);
  if (e.altKey || e.ctrlKey) {
    const anchor = Math.max(0, Math.min(visible.value, e.clientX-el.getBoundingClientRect().left-column));
    zoom(factor, anchor);
  } else if (e.shiftKey) {
    const lane=e.target.closest('[data-height-track]');
    if(!lane)return;
    const key=lane.dataset.heightTrack,before=lane.getBoundingClientRect();
    trackHeights.value.set(key,Math.max(key==='main'?branchRowHeight:32,Math.min(480,trackHeight(key)*factor)));
    if(before.height){
      const fraction=(e.clientY-before.top)/before.height;
      await nextTick();
      const after=lane.getBoundingClientRect();
      el.scrollTop+=after.top+fraction*after.height-e.clientY;
    }
  }
  else void panTo(el.scrollLeft+delta*unit);
}
function revealTick(t){
  const el=scroll.value;if(!el)return;
  if (t*scale.value < el.scrollLeft) el.scrollLeft=t*scale.value;
  else if (t*scale.value >= el.scrollLeft+visible.value) void panTo(t*scale.value-visible.value+1);
}
function key(e) {
  const el = scroll.value;
  if(props.picking||e.isComposing||e.target!==el)return;
  if(e.key==='Escape'&&drag){
    cancelDrag();e.preventDefault();e.stopPropagation();return;
  }
  if(drag||editingPointer!==null){e.stopPropagation();return;}
  const cmd=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  const ids=props.selectedKeys.length?[]:props.selectedClips;
  const playhead = props.tick*scale.value-el.scrollLeft;
  if(mod&&!e.altKey&&(cmd==='z'||cmd==='y')){
    if(!e.repeat)emit('history',cmd==='y'||e.shiftKey?1:-1);
  }else if(mod&&!e.altKey&&cmd==='a'){
    const visible=visibleClips();
    emit('select-clips',e.shiftKey?[]:visible,visible.includes(props.selected)?props.selected:visible[0]);
  }else if(mod&&!e.altKey&&!e.shiftKey&&['x','c','v'].includes(cmd)){
    if(!e.repeat){
      if(cmd==='v'&&props.canPaste)emit('clip-command','paste',props.activeBranch,props.tick);
      else if(cmd!=='v'&&ids.length)emit('clip-command',cmd==='x'?'cut':'copy',ids);
      else return;
    }
  }else if(e.altKey&&!mod&&['arrowleft','arrowright'].includes(cmd)&&ids.length){
    const anchor=props.entries.find(e=>e.clip.id===props.selected);
    if(anchor){
      const {min,max}=moveBounds(ids,anchor,anchor.clip.branch);
      const dt=(cmd==='arrowleft'?-1:1)*(e.shiftKey?5:1);
      if(min<=max)emit('place-clips',ids,anchor.clip.id,anchor.clip.branch,Math.max(min,Math.min(max,anchor.start+dt)));
    }
  }else if(e.altKey||mod)return;
  else if (['+','=','-'].includes(e.key)) zoom(e.key==='-' ? 0.8 : 1.25,
    playhead>=0 && playhead<=visible.value ? playhead : visible.value/2);
  else if (e.key==='\\') { browseEnd.value=0;scale.value=visible.value/paddedEnd.value; el.scrollLeft=0; }
  else if (cmd==='s'&&!e.shiftKey) {if(!e.repeat)toggleSnap();}
  else if (['j','k','l'].includes(cmd)&&!e.shiftKey) {if(!e.repeat)emit('shuttle',cmd==='j'?-1:cmd==='l'?1:0);}
  else if (e.key===' ') { if (!e.repeat) emit('toggle-play'); }
  else if (['delete','backspace'].includes(cmd)&&!e.shiftKey) {
    if(!e.repeat){
      if(props.selectedKeys.length)emit('remove-keys');
      else if(ids.length)emit('clip-command','delete',ids);
      else if(cmd==='delete'&&props.activeBranch)emit('delete-branch',props.activeBranch);
    }
  }
  else if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) {
    const edges=new Set([0,props.end,...layout.value.elements.filter(item=>item.e&&!rootClosed.value).flatMap(item=>[item.start,item.stop])]);
    const t = e.key==='Home' ? 0 : e.key==='End' ? props.end : e.key==='ArrowUp' ?
      Math.max(0,...[...edges].filter(t=>t<props.tick)) : e.key==='ArrowDown' ?
        Math.min(Math.max(props.end,props.tick),...[...edges].filter(t=>t>props.tick)) :
        Math.max(0,props.tick+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?5:1));
    emit('seek',t);
    revealTick(t);
  } else if(cmd==='escape'){emit('select-clips',[]);}
  else return;
  e.preventDefault();
  e.stopPropagation();
}
let drag;
let moveRequest=0,lastMove=null,editingPointer=null,clearEdit;
function trackEdit(e){
  if(props.picking){
    e.stopPropagation();
    return;
  }
  if(e.target.closest('.follow-handle'))return;
  if(editingPointer===null && e.target.closest('.bar,[data-summary],.key-point,.curve-handle')){
    editingPointer=e.pointerId;emit('edit-time',true);
    const doc=e.currentTarget.ownerDocument;
    const release=event=>{
      if(event.pointerId!==editingPointer)return;
      clearEdit();
    };
    clearEdit=()=>{
      for(const type of ['pointerup','pointercancel','lostpointercapture'])doc.removeEventListener(type,release,true);
      editingPointer=null;clearEdit=null;emit('edit-time',false);
    };
    for(const type of ['pointerup','pointercancel','lostpointercapture'])doc.addEventListener(type,release,true);
  }
}
function queueMove(e){
  if(!drag)return;
  lastMove=e;
  if(!moveRequest)moveRequest=requestAnimationFrame(()=>{moveRequest=0;if(lastMove)move(lastMove);lastMove=null;});
}
let scrubFrame=0;
function resetDrag(){cancelAnimationFrame(scrubFrame);scrubFrame=0;cancelAnimationFrame(moveRequest);moveRequest=0;lastMove=null;drag=null;marquee.value=null;clipDrop.value=null;}
function cancelDrag(){
  const gesture=drag;
  resetDrag();
  gesture?.restore?.();
  if(gesture?.mode==='clip-marquee'&&gesture.selected)emit('select-clips',gesture.selected);
  if(gesture?.mode==='marquee')emit('pick-keys',gesture.base);
  const el=scroll.value;
  const capture=gesture?.mode==='marquee'?gesture.plot:el;
  if(gesture&&capture?.hasPointerCapture(gesture.pointer))capture.releasePointerCapture(gesture.pointer);
  if(gesture)clearEdit?.();
}
onBeforeUnmount(()=>{resetDrag();clearEdit?.();});
function startMarquee(e,variable){
  if(e.button!==0)return;
  const additive=e.shiftKey||e.ctrlKey;
  drag={mode:'marquee',x:e.clientX,y:e.clientY,pointer:e.pointerId,variable,additive,base:additive?[...props.selectedKeys]:[],
    plot:e.currentTarget,rect:e.currentTarget.getBoundingClientRect()};
  scroll.value.focus({preventScroll:true});e.currentTarget.setPointerCapture(e.pointerId);
}
function beginPath(e,c,mode){
  if(e.button!==0)return;
  scroll.value.focus({preventScroll:true});
  if(e.altKey||e.shiftKey||e.ctrlKey||e.metaKey)return begin(e,props.entries.find(entry=>entry.clip.id===c.id),'move');
  const {pathStart:a,pathEnd:b}=c;
  emit('select',c.id);drag={mode:'path',part:mode,c,x:e.clientX,a,b,unit:scale.value,pointer:e.pointerId,
    restore:()=>emit('trim-path',c.id,a,b)};
  scroll.value.setPointerCapture(e.pointerId);
}
function pathBox(item){
  const c=item.e.clip,a=Math.min(c.pathStart,item.stop-item.start),b=Math.min(c.pathEnd,item.stop-item.start);
  const span=item.stop-item.start;
  return {left:`${a/span*100}%`,width:`${(b-a)/span*100}%`};
}
function shiftBranch(e,b) {
  if(e.button!==0)return;
  scroll.value.focus({preventScroll:true});
  emit('select-branch',b.id);
  drag={mode:'shift',branch:b.id,parent:b.parent,name:b.name,start:props.starts.get(b.id),
    rect:e.currentTarget.closest('.branch-lane').getBoundingClientRect(),bases:new Map(),x:e.clientX,y:e.clientY,unit:scale.value,pointer:e.pointerId};
  scroll.value.setPointerCapture(e.pointerId);
}
function resizeBranch(e,b) {
  if(e.button!==0)return;
  scroll.value.focus({preventScroll:true});
  const start=props.starts.get(b.id),natural=props.naturalEnds.get(b.id)-start;
  if(!Number.isFinite(start))return;
  const duration=b.duration;
  drag={branch:b.id,x:e.clientX,initial:Math.min(duration??natural,natural,props.end-start),natural,unit:scale.value,pointer:e.pointerId,
    restore:()=>emit('trim-branch',b.id,duration)};
  scroll.value.setPointerCapture(e.pointerId);
}
function begin(e, entry, mode) {
  if (e.button !== 0 || drag) return;
  scroll.value.focus({preventScroll:true});
  const track = e.currentTarget.closest('.lane');
  const rect = track.getBoundingClientRect();
  let ids=props.selectedClips;
  if(entry){
    if(e.altKey)mode='move';
    const id=entry.clip.id;
    if(mode==='move'&&!e.altKey&&(e.shiftKey||e.ctrlKey||e.metaKey)){
      const next=ids.includes(id)?ids.filter(key=>key!==id):[id,...ids];
      emit('select-clips',next);
      return;
    }
    if(mode!=='move'||!ids.includes(id)){ids=[id];emit('select',id);}
    else if(props.selectedKeys.length)emit('pick-keys',[]);
  }
  const start=entry?.clip.start,finish=entry?.clip.end;
  drag = { rect, x:e.clientX, y:e.clientY, entry, mode, start, finish, ids, pointer:e.pointerId,
    copy:mode==='move'&&e.altKey, grab:(e.clientX-rect.left)/scale.value-(entry?.start||0),
    restore:entry&&mode!=='move'?()=>emit('trim',entry.clip.id,start,finish):null };
  scroll.value.setPointerCapture(e.pointerId);
  move(e);
}
function beginLane(e,owner){
  if(e.button!==0||drag)return;
  scroll.value.focus({preventScroll:true});
  const selected=[...props.selectedClips],additive=e.shiftKey||e.ctrlKey||e.metaKey;
  drag={mode:'clip-marquee',pointer:e.pointerId,x:e.clientX,y:e.clientY,base:additive?selected:[],
    additive,owner,rect:e.currentTarget.closest('.branch-lane').getBoundingClientRect(),selected};
  scroll.value.setPointerCapture(e.pointerId);
}
function visibleClips(){
  return rootClosed.value?[]:layout.value.elements.filter(item=>item.e).map(item=>item.e.clip.id);
}
function moveBounds(ids,anchor,owner){
  let min=0,max=2147483646;
  for(const e of props.entries){
    if(!ids.includes(e.clip.id))continue;
    const branch=owner===anchor.clip.branch?e.clip.branch:owner,offset=e.start-anchor.start;
    min=Math.max(min,props.starts.get(branch)-offset);
    max=Math.min(max,(props.limits.get(branch)??Infinity)-1-offset,2147483646-(e.end-anchor.start));
  }
  return {min,max};
}
function scrub(clientX){
  const el=scroll.value,rect=el.getBoundingClientRect();
  const x=clientX-rect.left-column;
  const atPointer=()=>emit('seek',Math.max(0,Math.round((el.scrollLeft+Math.max(0,Math.min(visible.value,x)))/scale.value)));
  atPointer();
  cancelAnimationFrame(scrubFrame);
  const edge=24;
  const speed=x>visible.value-edge?Math.min(edge,x-visible.value+edge):x<edge?-Math.min(edge,edge-x):0;
  if(!speed||clientX===drag.x)return;
  const gesture=drag;
  let last;
  async function advance(now){
    if(drag!==gesture)return;
    const left=el.scrollLeft;
    const step=Math.max(1,Math.abs(speed)*(last==null?16:Math.min(40,now-last))/16);
    await panTo(left+Math.sign(speed)*step);
    if(drag!==gesture||el.scrollLeft===left)return;
    last=now;atPointer();scrubFrame=requestAnimationFrame(advance);
  }
  scrubFrame=requestAnimationFrame(advance);
}
function move(e) {
  if (!drag) return;
  if(drag.mode==='move'){
    if(!clipDrop.value&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3)return;
    drag.copy ||= e.altKey;
    const hit=scroll.value.ownerDocument.elementFromPoint(e.clientX,e.clientY),lane=hit?.closest('.branch-lane');
    if(!lane||!scroll.value.contains(lane)){clipDrop.value=null;return;}
    const owner=hit.closest('[data-summary]')?.dataset.summary||hit.closest('[data-branch]')?.dataset.branch;
    const rect=lane.getBoundingClientRect(),anchor=drag.entry,duration=anchor.end-anchor.start;
    const {min,max}=moveBounds(drag.ids,anchor,owner);
    if(!Number.isFinite(min)||max<min){clipDrop.value={invalid:true,x:e.clientX,y:e.clientY};return;}
    const {start,guide}=snapTick((e.clientX-rect.left)/scale.value-drag.grab,duration,
      snapTargets(owner,drag.copy?[]:drag.ids),min,max,8/scale.value);
    const top=ghostTop(rect,e.clientY);
    const origin=layout.value.elements.find(item=>item.e?.clip.id===anchor.clip.id)?.row??0;
    const ghosts=props.entries.filter(entry=>drag.ids.includes(entry.clip.id)).map(entry=>{
      const row=layout.value.elements.find(item=>item.e?.clip.id===entry.clip.id)?.row??origin;
      return {id:entry.clip.id,start:start+entry.start-anchor.start,duration:entry.end-entry.start,
        name:entry.clip.name,top:Math.max(1,Math.min(rect.height-23,top+rowTops.value[row]-rowTops.value[origin]))};
    });
    clipDrop.value={owner,start,guide,ghosts,copy:drag.copy,ids:drag.ids,x:e.clientX,y:e.clientY};
    return;
  }
  if(drag.mode==='shift'){
    if(!clipDrop.value && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3)return;
    const hit=scroll.value.ownerDocument.elementFromPoint(e.clientX,e.clientY);
    const lane=hit?.closest('.branch-lane');
    const branch=lane && scroll.value.contains(lane) ? hit.closest('[data-summary],[data-branch]') : null;
    let owner=branch?.dataset.summary||branch?.dataset.branch;
    const rect=lane?.getBoundingClientRect();
    if(lane && (Math.abs(e.clientY-drag.y)<=15 || hit.closest('[data-summary]')?.dataset.summary===drag.branch))owner=drag.parent;
    if(owner&&!drag.bases.has(owner))drag.bases.set(owner,props.branchDropBase(drag.branch,owner));
    const base=drag.bases.get(owner);
    const start=Math.max(base??0,drag.start+Math.round((e.clientX-drag.x+(drag.rect.left-(rect?.left??drag.rect.left)))/drag.unit));
    if(!Number.isFinite(base))owner=null;
    clipDrop.value={owner,start,x:e.clientX,y:e.clientY,top:rect?e.clientY-rect.top-11:0,
      branch:drag.branch,invalid:lane&&!owner,duration:Math.min(props.finishes.get(drag.branch),props.end)-drag.start,name:drag.name};
    return;
  }
  if(drag.mode==='marquee'||drag.mode==='clip-marquee'){
    if(!marquee.value && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3)return;
    const left=Math.min(drag.x,e.clientX),right=Math.max(drag.x,e.clientX),top=Math.min(e.clientY,drag.y),bottom=Math.max(e.clientY,drag.y);
    marquee.value={left:`${left}px`,top:`${top}px`,width:`${right-left}px`,height:`${bottom-top}px`};
    const clips=drag.mode==='clip-marquee',selector=clips?'[data-clip]':'[data-key-id]';
    const hits=[...scroll.value.querySelectorAll(selector)].filter(n=>{
      const r=n.getBoundingClientRect();return r.right>=left && r.left<=right && r.top<=bottom && r.bottom>=top;
    });
    const ids=[...new Set([...drag.base,...hits.map(n=>clips?n.dataset.clip:n.dataset.keyId)])];
    if(clips)emit('select-clips',ids);else emit('pick-keys',ids);
    return;
  }
  if(drag.mode==='path'){
    const {c,a,b,part}=drag,dt=Math.round((e.clientX-drag.x)/drag.unit),limit=Math.max(b,c.end-c.start);
    const start=part==='end'?a:Math.max(0,Math.min(part==='start'?b-1:limit-(b-a),a+dt));
    emit('trim-path',c.id,start,part==='move'?start+b-a:part==='end'?Math.min(limit,Math.max(a+1,b+dt)):b);return;
  }
  if(drag.branch) {
    const n=Math.max(0,Math.min(drag.natural,drag.initial+Math.round((e.clientX-drag.x)/drag.unit)));
    emit('trim-branch',drag.branch,n===drag.natural?null:n);return;
  }
  const { x,entry,mode,start,finish } = drag;
  if (!entry) return scrub(e.clientX);
  const left=entry.start-start,edge=mode==='start'?start:finish;
  const targets=snapTargets(entry.clip.branch,[entry.clip.id]);
  const {start:trimmed,guide}=snapTick(left+edge+(e.clientX-x)/scale.value,0,targets,
    left+(mode==='start'?0:start+1),mode==='start'?left+finish-1:2147483646,8/scale.value);
  const delta=trimmed-edge-left;
  if(e.clientX===x&&!clipDrop.value)return;
  clipDrop.value={guide};
  const a = mode==='end' ? start : Math.max(0, mode==='start' ? Math.min(finish-1,start+delta) : start+delta);
  const b = mode==='end' ? Math.max(start+1,finish+delta) : mode==='start' ? finish : a+finish-start;
  emit('trim',entry.clip.id,a,b);
}
function finish(e) {
  if(drag && (lastMove || ['move','shift','clip-marquee'].includes(drag.mode) || (e.clientX!==drag.x && drag.mode!=='marquee')))move(e);
  if(drag?.mode==='marquee'&&!marquee.value){
    if(drag.additive)emit('pick-keys',drag.base);
    else emit('select-variable',drag.variable);
    emit('seek',Math.max(0,Math.round((e.clientX-drag.rect.left)/scale.value)));
  }
  if(drag?.mode==='clip-marquee'&&!marquee.value&&!drag.additive){
    emit('select-branch',drag.owner??props.activeBranch);
    emit('seek',Math.max(0,Math.round((e.clientX-drag.rect.left)/scale.value)));
  }
  marquee.value=null;
  if(drag?.mode==='shift' && clipDrop.value?.owner) {
    const {owner,start}=clipDrop.value;
    if(owner!==drag.parent || start!==drag.start){
      const id=drag.branch;
      emit('reparent',id,owner,start);
      if(owner!==drag.parent)reveal(owner);
      nextTick(()=>{
        const el=scroll.value?.querySelector(`[data-summary="${CSS.escape(id)}"]`);
        if(el && allowsUiMotion(el))
          el.animate([{boxShadow:'inset 0 0 0 2px var(--accent)'},{boxShadow:'inset 0 0 0 0 transparent'}],{duration:320});
      });
    }
  }
  if(drag?.mode==='move' && clipDrop.value?.owner) {
    const {owner,start,copy}=clipDrop.value;
    emit('place-clips',drag.ids,drag.entry.clip.id,owner,start,copy);
  } else if(drag?.mode==='move'&&!clipDrop.value&&!drag.copy&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3) {
    emit('select',drag.entry.clip.id);
  }
  resetDrag();
}
</script>
<template>
  <div ref="scroll" class="score-scroll" role="region" tabindex="0" aria-label="多轨时间线"
    @scroll="onScroll" @wheel.prevent="wheel" @keydown="key" @dragover="hoverFile" @drop.stop="dropFile" @dragleave="!$event.currentTarget.contains($event.relatedTarget)&&(hint=null)" @dragend="hint=null"
    @dragstart.capture.prevent.stop @selectstart.prevent @pointerdown.left.capture.prevent="trackEdit"
    @pointermove="queueMove" @pointerup="finish" @pointercancel="cancelDrag" @lostpointercapture="cancelDrag" @contextmenu.prevent.stop="!picking && branchMenu($event)">
    <div class="score-grid" :style="{width:`${width+column}px`,'--column':`${column}px`,'--head':`${tick*scale}px`}">
      <strong class="track-name corner">轨道</strong>
      <div class="lane ruler" :data-px-per-tick="scale" title="滚轮：水平浏览；Shift + 滚轮：缩放曲线高度；Alt + 滚轮：缩放时间刻度；\：适配全长" @pointerdown="begin($event,null,'seek')">
        <span v-for="t in marks" :key="t" :style="{left:`${t*scale}px`}">{{ t }}</span>
      </div>
      <div class="track-name branch-name" :inert="picking" data-height-track="main" title="Ctrl + 左键：恢复此轨道高度" @click.capture.ctrl.left.exact.stop.prevent="trackHeights.delete('main')">
        <button :aria-expanded="!rootClosed" :title="rootClosed?'展开分支':'折叠分支'" :aria-label="rootClosed?'展开分支':'折叠分支'" @click="resizeBranches()"><SharedIcon name="chevron-right" :style="{transform:rootClosed?'none':'rotate(90deg)'}"/></button>
        <button :disabled="!layout.main" @click="layout.main&&emit('select-branch',layout.main.id)">{{ layout.main?.name||'主时间线' }}</button>
      </div>
      <div class="lane branch-lane" data-height-track="main" :data-branch="layout.main?.id" :style="{height:`${rowTops.at(-1)+branchRows*(branchHeight-branchRowHeight)+(rootDropVisible?branchHeight:0)}px`}" @pointerdown.self="beginLane($event,layout.main?.id)">
        <small v-if="!entries.length && branches.length===1 && !hint" class="drop-prompt">拖入素材，松手处就是出场时间</small>
        <div v-if="mainFrame" class="main-region" :style="mainFrame" :data-main-region="layout.main.id"><span v-if="rootClosed">{{ layout.main.name }} · {{ finishes.get(layout.main.id)-starts.get(layout.main.id) }} t</span></div>
        <template v-for="item in rootClosed?[]:layout.elements" :key="item.branch?.id||item.e.clip.id">
          <template v-if="item.branch">
            <div v-if="item.body" class="branch-region" :class="{'drop-target':clipDrop?.owner===item.branch.id||hint?.branch===item.branch.id}" :data-branch="item.branch.id" :style="{...box(item),height:`${rowTops[item.row+item.height]-rowTops[item.row]-3}px`}" @pointerdown="beginLane($event,item.branch.id)"></div>
            <AnimationBranchClip :style="box(item)" :branch="item.branch" :closed="!item.body" :duration="finishes.get(item.branch.id)-item.start" :class="{active:activeBranch===item.branch.id,'drag-origin':clipDrop?.branch===item.branch.id,'drop-target':clipDrop?.owner===item.branch.id||hint?.branch===item.branch.id&&!hint.clip}" @move="shiftBranch($event,item.branch)" @fold="resizeBranches(item.branch.id)" @trim="resizeBranch($event,item.branch)"/>
          </template>
          <div v-else class="bar" @dblclick.stop="!picking && item.e.asset?.type==='display' && $emit('enter-members',[])" :data-clip="item.e.clip.id" :data-branch="item.owner" :data-snap="hint?.clip===item.e.clip.id?hint.mode:null" :title="`${item.e.clip.name} · 全局 ${item.start} : ${item.e.end}`"
            :class="{composition:item.e.asset?.type==='composition',selected:selectedClips.includes(item.e.clip.id),'follow-target':!picking && selectedTarget===item.e.clip.id,'drag-origin':!clipDrop?.copy&&clipDrop?.ids?.includes(item.e.clip.id),'has-local-path':item.e.clip.localPath}" :style="box(item)" @pointerdown.stop="begin($event,item.e,'move')">
            <button v-if="picking" class="pick-target" :disabled="item.e.clip.id===selected || !item.e.source"
              :title="item.e.clip.id===selected ? '当前对象，不能跟随自己' : !item.e.source ? '素材失效，请先重新定位' : `跟随 ${item.e.clip.name} · 保持原位`"
              @click.stop="emit('pick-target',item.e.clip.id)">
              <span class="pick-label">
                <SharedIcon v-if="item.e.clip.id!==selected" name="coo-point-selection"/>
                {{ item.e.clip.id===selected ? '当前对象' : !item.e.source ? '素材失效' : tick < item.start ? `${item.start} t 出场` : tick >= item.start+item.e.life ? '已结束' : '跟随' }} ·
                <span>{{ item.e.clip.name }}</span>
              </span>
            </button>
            <template v-else>
            <i title="调整出场" @pointerdown.stop="begin($event,item.e,'start')"></i>
            <span><span class="clip-caption" :style="labelMargins(item)">{{ item.e.clip.name }} · {{ item.start-item.origin }} : {{ item.e.end-item.origin }}</span></span>
            <AnimationFollowHandle v-if="(item.stop-item.start)*scale>=56" :entry="item.e" :entries="entries" :tick="tick" :bound-id="boundTarget(item.e)"
              @stop="emit('shuttle',0)" @pick="emit('follow-clip',item.e.clip.id,$event)"/>
            <i title="调整结束" @pointerdown.stop="begin($event,item.e,'end')"></i>
          <div v-if="item.e.clip.localPath" class="local-path-bar" :style="pathBox(item)" :title="`临时路径 · ${item.e.clip.pathStart} : ${item.e.clip.pathEnd} t`" @pointerdown.stop="beginPath($event,item.e.clip,'move')">
            <i title="调整临时路径起点" @pointerdown.stop="beginPath($event,item.e.clip,'start')"></i>
            <span>临时路径 · {{ item.e.clip.pathStart }} : {{ item.e.clip.pathEnd }}</span>
            <i title="调整临时路径终点" @pointerdown.stop="beginPath($event,item.e.clip,'end')"></i>
          </div></template></div>
        </template>
        <div v-if="rootDropVisible" class="root-drop" :class="{'drop-target':clipDrop.owner===layout.main?.id}">{{ layout.main?.name }}</div>
        <div v-if="clipDrop?.branch&&clipDrop.owner" class="clip-ghost branch-ghost" :style="{left:`${clipDrop.start*scale}px`,top:`${clipDrop.top}px`,width:`${clipDrop.duration*scale}px`}">{{ clipDrop.name }}</div>
        <div v-for="ghost in clipDrop?.ghosts" :key="ghost.id" class="clip-ghost" :style="{left:`${ghost.start*scale}px`,top:`${ghost.top}px`,width:`${ghost.duration*scale}px`}">{{ ghost.name }}</div>
        <div v-if="hint" class="clip-ghost asset-ghost" :data-drop-tick="hint.tick" :style="{left:`${hint.tick*scale}px`,top:`${hint.top}px`,width:`${defaultClipDuration*scale}px`}">{{ hintLabels[hint.mode] }}</div>
        <div v-if="(hint?.tick??clipDrop?.guide)!=null" class="drop-guide" :style="{left:`${(hint?.guide??hint?.tick??clipDrop.guide)*scale}px`}"></div>
      </div>
      <template v-for="track in picking ? [] : memberTracks" :key="track.id">
        <button class="track-name" :aria-pressed="track.active" :title="track.name" @click="$emit('enter-members',[track.id])">{{ track.name }}</button>
        <div class="lane" :data-member-lane="track.id" @pointerdown.self="begin($event,null,'seek')">
          <button v-for="t in track.times" :key="t" :title="`${track.name} · ${t} t`" :aria-label="`${track.name} · ${t} t`" :style="{position:'absolute',left:`${t*scale}px`,transform:'translateX(-50%)'}" @click="emit('seek',t);$emit('enter-members',[track.id])"><SharedIcon name="coo-keyframe"/></button>
        </div>
      </template>
      <template v-for="v in picking ? [] : variables" :key="v.id"><template v-for="axis in lanesFor(v)" :key="axis">
        <div class="track-name branch-name variable-name" :data-height-track="variableTrack(v,axis)" title="Ctrl + 左键：恢复此轨道高度" @click.ctrl.left.exact="trackHeights.delete(variableTrack(v,axis))" @contextmenu.prevent.stop="keyMenu($event,v,axis,null,tick)">
          <button type="button" class="variable-label" :title="v.name" :aria-pressed="selectedVariableId===v.id" @click.exact="emit('select-variable',v)">{{ v.name }}{{ axis?' · '+axis.toUpperCase():'' }}</button>
          <button :title="`在播放头添加关键帧：${v.name}${axis.toUpperCase()}`" :aria-label="`在播放头添加关键帧：${v.name}${axis.toUpperCase()}`" @click.stop="emit('add-key',v,tick,axis)"><SharedIcon name="coo-keyframe-add"/></button>
        </div>
        <div class="lane variable-lane" :data-height-track="variableTrack(v,axis)" :style="{height:`${trackHeight(variableTrack(v,axis))}px`}"><AnimationKeyLane :variable="v" :axis="axis" :end="horizon" :selected="selectedKeys" @marquee="startMarquee($event,v)" @menu="(e,k,t)=>keyMenu(e,v,axis,k,t)"
          @add="emit('add-key',v,$event,axis)" @select="(k,toggle,keep)=>emit('select-key',v,k,toggle,keep)" @remove="k=>{if(!selectedKeys.includes(k.id))emit('select-key',v,k);emit('remove-keys')}" @shift="(k,t,dt,dy)=>emit('shift-keys',v,axis,k,t,dt,dy)"/></div>
      </template>
      </template>
    </div>
    <output v-if="hint" class="snap-hint" :style="{left:`${hint.x}px`,top:`${hint.y-12}px`}">{{ hintLabels[hint.mode] }} · {{ branches.find(b=>b.id===hint.branch)?.name }} · {{ hint.tick }} t</output>
    <output v-if="clipDrop?.owner||clipDrop?.invalid" class="snap-hint" :style="{left:`${clipDrop.x}px`,top:`${clipDrop.y-12}px`}">{{ clipDrop.invalid?'不能放入此分支':`${clipDrop.copy?'复制至 ':clipDrop.branch?'移至 ':''}${branches.find(b=>b.id===clipDrop.owner)?.name} · ${clipDrop.start} t` }}</output>
    <Teleport v-if="menu||marquee" :to="(menu?.doc||scroll.ownerDocument).body">
      <div v-if="marquee" class="key-marquee" :style="marquee"></div>
      <AnimationTimelineMenu v-if="menu" :menu="menu" @action="action" @close="closeMenu"/>
    </Teleport>
  </div>
</template>
<style scoped>
.score-scroll{overflow:auto;overscroll-behavior:contain;min-height:0;flex:1}.score-grid{display:grid;grid-template-columns:var(--column) minmax(0,1fr);grid-auto-rows:minmax(30px,auto);align-content:start}
.track-name.branch-name{display:flex;align-items:center;gap:2px;padding:0 4px 0 var(--indent,4px)}.branch-name button,.branch-name span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.animation-editor .variable-name .variable-label{display:block;min-height:0;padding:2px 4px;background:transparent;border-color:transparent;text-align:left}
.animation-editor .variable-name .variable-label:hover,.animation-editor .variable-name .variable-label[aria-pressed=true]{background:color-mix(in srgb,var(--accent) 18%,var(--panel));border-color:var(--accent)}
.variable-name button:last-child{flex:none}
.branch-region{position:absolute;box-sizing:border-box;border:1px solid color-mix(in srgb,var(--branch-color) 72%,var(--line));background:color-mix(in srgb,var(--branch-color) 17%,var(--panel));border-radius:var(--radius3)}
.branch-lane{user-select:none}
.drop-prompt{position:sticky;left:calc(var(--column) + var(--space-2));pointer-events:none;line-height:30px}
.animation-editor .score-scroll :is(.branch-lane,.bar){overflow:clip}
.bar>span{flex:1;min-width:0;text-align:center}
.bar span.clip-caption{display:block;text-overflow:ellipsis;font:500 11px/18px var(--font-sans);font-variant-numeric:tabular-nums}
.animation-editor .score-scroll .bar :deep(button.follow-handle) {
  position:sticky;right:10px;z-index:1;min-height:0;height:20px;width:24px;margin-inline:2px;
  padding:0;background:transparent;border:0;box-shadow:none;cursor:crosshair;
}
.animation-editor .score-scroll .bar :deep(button.follow-handle[aria-disabled=true]){cursor:not-allowed;opacity:.4}
.animation-editor .score-scroll .bar :deep(button.follow-handle:is(:hover,.dragging):not([aria-disabled=true])){background:color-mix(in srgb,var(--text) 15%,transparent)}
.bar.follow-target{box-shadow:inset 0 0 0 1px var(--success,var(--accent))}
.animation-editor .score-scroll .bar button.pick-target{position:absolute;inset:0;width:100%;min-height:0;padding-block:0;justify-content:flex-start;white-space:nowrap;overflow:clip;opacity:1}
.animation-editor .score-scroll .bar .pick-label{display:inline-flex;align-items:center;gap:var(--space-1);position:sticky;left:calc(var(--column) + var(--space-2));min-width:0;font:inherit}
.animation-editor .score-scroll .bar .pick-label span{font:inherit;text-overflow:ellipsis}
.animation-editor .score-scroll .bar button.pick-target:enabled{cursor:crosshair;background:color-mix(in srgb,var(--accent) 14%,var(--panel));border:1px dashed var(--accent)}
.animation-editor .score-scroll .bar button.pick-target:is(:hover,:focus-visible):enabled{background:color-mix(in srgb,var(--accent) 32%,var(--panel));border-style:solid;outline:2px solid var(--accent);outline-offset:-2px}
@media(prefers-reduced-motion:no-preference){
  .pick-target:enabled{animation:target-ready var(--ui-motion-fold,220ms) ease-out}
  @keyframes target-ready{from{opacity:.5;transform:translateY(3px)}}
}
.score-grid,.score-grid *{user-select:none;-webkit-user-drag:none}
.key-marquee{position:fixed;z-index:1100;pointer-events:none;border:1px solid var(--accent);background:color-mix(in srgb,var(--accent) 15%,transparent)}
.bar.has-local-path{height:38px;box-sizing:border-box;padding-bottom:16px}
.local-path-bar{position:absolute;bottom:1px;display:flex;align-items:center;justify-content:space-between;height:15px;background:color-mix(in srgb,var(--success,#54ad93) 24%,var(--panel));border:1px solid color-mix(in srgb,var(--success,#54ad93) 65%,var(--panel));border-radius:var(--radius3);box-sizing:border-box;cursor:grab;overflow:hidden}
.local-path-bar span{font:11px monospace;white-space:nowrap;overflow:hidden}.local-path-bar i{width:8px;align-self:stretch;flex:none;cursor:ew-resize;background:var(--line2)}
.main-region{position:absolute;inset-block:0;box-sizing:border-box;border:1px solid color-mix(in srgb,var(--accent) 65%,var(--line));background:color-mix(in srgb,var(--accent) 8%,var(--panel));border-radius:var(--radius3);pointer-events:none;overflow:hidden}
.main-region span{padding-inline:6px;line-height:28px;white-space:nowrap}
.root-drop{position:absolute;bottom:0;inset-inline:0;height:28px;border-top:1px dashed var(--line2);padding-left:6px;color:var(--muted);line-height:28px}
.clip-ghost{position:absolute;z-index:1;pointer-events:none;height:22px;overflow:hidden;white-space:nowrap;box-sizing:border-box;padding:2px 6px;border:1px dashed var(--accent);border-radius:var(--radius3);background:color-mix(in srgb,var(--accent) 30%,var(--panel));opacity:.85}
.drop-guide{position:absolute;z-index:1;inset-block:0;border-left:1px dashed var(--accent);pointer-events:none}
.drop-target{outline:2px solid var(--accent);outline-offset:-2px}
.drag-origin{opacity:.45;border-style:dashed}
.branch-ghost{height:26px;border-style:solid;box-shadow:var(--elev-2);font-weight:600}
@media(prefers-reduced-motion:no-preference){.branch-ghost{animation:branch-lift .12s ease-out}@keyframes branch-lift{from{opacity:.45;transform:translateY(2px)}to{opacity:.85;transform:translateY(0)}}}
.root-drop.drop-target,.branch-region.drop-target{background:color-mix(in srgb,var(--accent) 18%,var(--panel))}
.bar[data-snap=before]{border-left:4px solid var(--accent)}.bar[data-snap=after]{border-right:4px solid var(--accent)}.bar[data-snap=above]{border-top:3px solid var(--accent)}.bar[data-snap=below]{border-bottom:3px solid var(--accent)}.snap-hint{position:fixed;z-index:50;transform:translate(-50%,-100%);background:var(--solid,var(--card));color:var(--accent-text,var(--text));padding:2px 6px;pointer-events:none;border:1px solid var(--accent);border-radius:var(--radius3)}
.track-name,.lane{border-bottom:1px solid var(--line);min-width:0}.track-name{position:sticky;left:0;background:var(--panel);z-index:2;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:5px 10px}
.lane{position:relative;touch-action:none;overflow:hidden}.lane:after{content:'';position:absolute;left:var(--head);top:0;bottom:0;border-left:2px solid var(--accent);pointer-events:none}
.ruler,.corner{position:sticky;top:0;background:var(--panel);z-index:3}.corner{z-index:4}
.ruler span{position:absolute;font:11px monospace;color:var(--muted);top:6px;border-left:1px solid var(--line2);padding-left:3px}.bar{height:22px;top:4px;position:absolute;background:color-mix(in srgb,var(--accent) 32%,var(--panel));display:flex;align-items:center;justify-content:space-between;border-radius:var(--radius3);cursor:grab;user-select:none;overflow:hidden}
.bar.composition{background:color-mix(in srgb,#ac79d9 45%,var(--panel))}.bar.selected{outline:1px solid var(--accent-text,var(--accent));outline-offset:-1px}.bar span{overflow:hidden;white-space:nowrap;font:11px monospace}.bar i{width:8px;align-self:stretch;cursor:ew-resize;flex-shrink:0;background:color-mix(in srgb,var(--text) 15%,transparent)}
@media (forced-colors: active) {
  .bar { border: 1px solid CanvasText; }
  .bar.selected, .drop-target, .local-path-bar { outline: 1px solid Highlight; outline-offset: -1px; }
  .lane:after, .drop-guide { border-color: Highlight; }
}
</style>
