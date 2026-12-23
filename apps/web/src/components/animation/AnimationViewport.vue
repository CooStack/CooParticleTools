<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { Raycaster, Vector2 } from 'three';
import { createDisplayLayer } from '../../modules/display/layer';
import { displayMotion } from '../../modules/animation/display-motion';
import { evaluateEmittedDisplay } from '../../modules/generator/display-preview';
import PreviewCanvas from '../PreviewCanvas.vue';
import SharedIcon from '../SharedIcon.vue';
import { createPathViewport } from '../../modules/generator/path-viewport.js';
import { createParticlePath } from '../../modules/generator/path.js';
import { createTransformGizmo } from '../../modules/pointsbuilder/editor/transform-gizmo.ts';
import { Box3,Vector3,BufferGeometry,Float32BufferAttribute,Group,LineSegments,LineBasicMaterial,Points,PointsMaterial } from 'three';
import { variableAt,vectorTrace } from '../../modules/animation/keyframes.js';
import { parseGeneratorVectorLiteral } from '../../modules/generator/bindings.js';
const props = defineProps({ displays:Array, motionEntries:Object, root:String, points:Array, interpolationMs:Number, path:Object, origin:Object, selection:Object, cameraState:Object, vectorTrack:Object, pointTarget:Object, spatialGuide:Array, tick:Number });
const emit = defineEmits(['pick-display','move-member','selection','anchors','camera','move-point','select-control','select-keyframe']);
const displayError=ref('');
const motionError = ref('');
const particles=computed(()=>props.points.filter(p=>!p.displayEmission));
let layer, press, motion;
function syncDisplays(){
  if(!layer)return;
  const nodes=[...(props.displays||[])];
  const births = [];
  for(const point of props.points)if(point.displayEmission){
    births.push(point);
    for(const node of evaluateEmittedDisplay(point,ctx.camera.position))nodes.push({...node,clipId:point.clipId});
  }
  motion = props.interpolationMs > 0 ? displayMotion(props.motionEntries, births, ctx.camera.position) : undefined;
  motionError.value = '';
  layer.sync(nodes,props.tick,props.interpolationMs>0);
}
function interpolateDisplays(alpha){
  try {
    layer?.interpolate(alpha, motion);
  } catch (error) {
    motion = undefined;
    layer.interpolate(1);
    motionError.value = `动作插值失败：${error.message}`;
  }
}
function pickDisplay(event){
  if(!layer.group.children.length||gizmo.blocks(event)||!press||Math.hypot(event.clientX-press.x,event.clientY-press.y)>4)return;
  const rect=ctx.canvas.getBoundingClientRect(),ray=new Raycaster();
  ray.setFromCamera(new Vector2(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height),ctx.camera);
  let hit=ray.intersectObject(layer.group,true)[0]?.object;
  if(!hit)return;
  while(hit.parent!==layer.group)hit=hit.parent;
  event.preventDefault();
  emit('pick-display',{id:hit.userData.displayId,clipId:hit.userData.clipId,event});
}
watch(()=>[props.displays,props.points],syncDisplays);
let ctx, overlay, gizmo;
let trace, guide;
let markers=[],markerKeys=[];
const projected=new Vector3();
const snap={shiftSnapStep:1,ctrlSnapStep:5,combinedSnapStep:10};
function setPositions(mesh,values){
  mesh.geometry.dispose();
  mesh.geometry=new BufferGeometry();
  mesh.geometry.setAttribute('position',new Float32BufferAttribute(values.flatMap(p=>[p.x,p.y,p.z]),3));
}
function syncTrace(){
  if(!trace)return;
  trace.visible=!!props.vectorTrack;
  if(!trace.visible){markers=[];markerKeys=[];return;}
  const data=vectorTrace(props.vectorTrack);
  ({markers,markerKeys}=data);
  setPositions(trace.children[0],data.lines);setPositions(trace.children[1],markers);syncCursor();
}
function syncCursor(){
  if(!trace||!props.vectorTrack)return;
  const {x,y,z}=parseGeneratorVectorLiteral(variableAt(props.vectorTrack,props.tick));
  trace.children[2].position.set(x,y,z);
}
function syncGuide(){
  if(!guide)return;
  const p=props.spatialGuide;
  guide.visible=!!p;
  if(!p)return;
  setPositions(guide.children[0],p);
  setPositions(guide.children[1],[p[1]]);
  setPositions(guide.children[2],[p[2]]);
}
function pickPoint(event,rect){
  const x=event.clientX-rect.left,y=event.clientY-rect.top;
  // CSS pixels keep the hit target usable regardless of zoom and pixel ratio.
  const radius=event.pointerType==='touch'?20:12;
  let hit;
  ctx.camera.updateMatrixWorld();
  function consider(point,target){
    const p=projected.copy(point).project(ctx.camera);
    if(![p.x,p.y,p.z].every(Number.isFinite)||Math.abs(p.x)>1||Math.abs(p.y)>1||Math.abs(p.z)>1)return;
    const distance=Math.hypot(x-(p.x+1)*rect.width/2,y-(1-p.y)*rect.height/2);
    if(distance>radius||(hit&&(distance>hit.distance||(distance===hit.distance&&p.z>=hit.depth))))return;
    hit={...target,distance,depth:p.z};
  }
  for(let i=0;i<markers.length;i++){
    if(markerKeys[i].length)consider(markers[i],{keys:markerKeys[i]});
  }
  if(props.spatialGuide){
    consider(props.spatialGuide[1],{part:'outgoing'});
    consider(props.spatialGuide[2],{part:'incoming'});
  }
  return hit;
}
function pointPointer(event){
  if(event.type==='pointerdown')press={x:event.clientX,y:event.clientY};
  const control=gizmo?.control;
  if(control?.object){
    const step=event.ctrlKey?(event.shiftKey?snap.combinedSnapStep:snap.ctrlSnapStep):event.shiftKey?snap.shiftSnapStep:null;
    if(control.translationSnap!==step)control.setTranslationSnap(step);
  }
  if(event.type!=='pointerdown'||event.button!==0||!props.vectorTrack||gizmo?.dragging)return;
  const rect=ctx.canvas.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  const hit=pickPoint(event,rect);
  if(!hit)return;
  if(control?.object){
    control.pointerHover({x:(event.clientX-rect.left)/rect.width*2-1,y:1-(event.clientY-rect.top)/rect.height*2,button:0});
    const current=props.pointTarget;
    const sameTarget=hit.keys? !current?.part&&hit.keys.includes(current?.keyId):hit.part===current?.part;
    // The gizmo owns its handles except for direct clicks on another visible marker.
    const markerHalfSize=hit.keys?3:4;
    if(control.axis&&(sameTarget||hit.distance>markerHalfSize))return;
  }
  event.stopImmediatePropagation();
  if(hit.keys)emit('select-keyframe',hit.keys);
  else emit('select-control',hit.part);
}
function syncPoint(){
  if(!gizmo)return;
  gizmo.cancel();
  const target=props.pointTarget;
  const {control}=gizmo;
  control.enabled=!!target;
  control.showX=!target?.axis || target.axis==='x';
  control.showY=!target?.axis || target.axis==='y';
  control.showZ=!target?.axis || target.axis==='z';
  gizmo.sync(target ? new Vector3(target.point.x,target.point.y,target.point.z) : null);
}
function cancelPoint(event){
  if(event.code==='Escape' && gizmo?.cancel()){
    event.preventDefault();event.stopImmediatePropagation();
  }
}
function focusTrace(){
  if(!trace?.visible)return;
  const bounds=new Box3().setFromObject(trace);
  if(guide.visible)bounds.union(new Box3().setFromObject(guide));
  const hasPoint=!!gizmo?.control.object;
  if(hasPoint)bounds.expandByPoint(gizmo.pivot.position);
  if(bounds.isEmpty())return;
  const {camera,controls,canvas}=ctx,center=bounds.getCenter(new Vector3());
  const radius=Math.max(.35,bounds.getSize(new Vector3()).length()/2);
  const vertical=camera.fov*Math.PI/360,half=Math.min(vertical,Math.atan(Math.tan(vertical)*camera.aspect));
  const direction=camera.position.clone().sub(controls.target).normalize();
  const height=canvas.clientHeight||1;
  const padding=hasPoint?Math.max(1.15,height/Math.max(height-100,height/2)):1.15;
  camera.position.copy(center).addScaledVector(direction,padding*radius/Math.sin(half));
  controls.target.copy(center);controls.update();
}
function sync() {
  overlay?.setState({ ...snap, editing:true, visible:!!props.path, owner:props.path?.id, origin:props.origin,
    selection:props.selection, path:props.path && { ...createParticlePath(), enabled:true, segmentType:'BEZIER', progressMode:'PARAMETER',
      points:props.path.anchors.map(p=>({position:p.point,inHandle:p.incoming,outHandle:p.outgoing,handleMode:'free'})) } });
}
function camera() { if (ctx) emit('camera',{eye:ctx.camera.position.toArray(), target:ctx.controls.target.toArray()}); }
function ready(context) {
  ctx = context;
  layer=createDisplayLayer(props.root,ctx.scene,message=>displayError.value=message,ctx.gridBlend);
  syncDisplays();
  for(const name of ['click','dblclick','contextmenu'])ctx.canvas.addEventListener(name,pickDisplay);
  if (props.cameraState) {
    ctx.camera.position.fromArray(props.cameraState.eye); ctx.controls.target.fromArray(props.cameraState.target); ctx.controls.update();
  }
  ctx.controls.addEventListener('change',camera);
  overlay = createPathViewport(ctx, {select:s=>emit('selection',s), commit:p=>emit('anchors',p.points.map(n=>({point:n.position,incoming:n.inHandle,outgoing:n.outHandle})))});
  ctx.canvas.addEventListener('pointerdown',pointPointer,true);
  ctx.canvas.addEventListener('pointermove',pointPointer,true);
  gizmo=createTransformGizmo({...ctx,orbit:ctx.controls,
    onStart:()=>props.pointTarget,
    onEnd:target=>{
      const {x,y,z}=gizmo.pivot.position;
      if(gizmo.pivot.position.equals(target.point))return;
      if(target.member)emit('move-member',target.member,{x,y,z});
      else emit('move-point',target,{x,y,z});
    }
  });
  gizmo.helper.name='animation-point-transform';
  window.addEventListener('keydown',cancelPoint,true);
  ctx.canvas.addEventListener('lostpointercapture',gizmo.cancel);
  trace=new Group();guide=new Group();
  trace.name='animation-vector-trace';
  const dots=(color,size)=>new Points(new BufferGeometry(),new PointsMaterial({color,size,sizeAttenuation:false,depthTest:false}));
  trace.add(new LineSegments(new BufferGeometry(),new LineBasicMaterial({color:0x4fcfd5,depthTest:false})),dots(0x4fcfd5,6),dots(0xffbf56,9));
  guide.name='animation-spatial-controls';
  guide.add(new LineSegments(new BufferGeometry(),new LineBasicMaterial({color:0x8494a8,depthTest:false})),dots(0xf08fba,8),dots(0x89b9ff,8));
  // Particles are transparent draws; editor guides must render in that same pass, after them.
  [...trace.children,...guide.children].forEach((mesh,i)=>{mesh.renderOrder=100+i;mesh.material.transparent=true;mesh.material.depthWrite=false;});
  setPositions(trace.children[2],[{x:0,y:0,z:0}]);
  ctx.scene.add(trace,guide);sync();syncTrace();syncGuide();syncPoint();
}
watch(()=>[props.path,props.origin,props.selection],sync,{deep:true});
watch(()=>props.vectorTrack,syncTrace,{deep:true});
watch(()=>props.tick,syncCursor);
watch(()=>props.pointTarget,syncPoint);
watch(()=>props.spatialGuide,syncGuide);
onBeforeUnmount(()=>{ctx?.controls.removeEventListener('change',camera);overlay?.dispose();
  layer?.dispose();
  for(const name of ['click','dblclick','contextmenu'])ctx?.canvas.removeEventListener(name,pickDisplay);
  window.removeEventListener('keydown',cancelPoint,true);
  if(gizmo){
    ctx.canvas.removeEventListener('lostpointercapture',gizmo.cancel);
    ctx.canvas.removeEventListener('pointerdown',pointPointer,true);
    ctx.canvas.removeEventListener('pointermove',pointPointer,true);
  }
  gizmo?.dispose();
  for(const group of [trace,guide]){
    group?.removeFromParent();group?.children.forEach(m=>{m.material.dispose();m.geometry.dispose();});
  }
});
</script>
<template>
  <PreviewCanvas bare :points="particles" :interpolation-ms="interpolationMs" @ready="ready" @interpolate="interpolateDisplays" />
  <output v-if="motionError || displayError" class="display-error" role="alert">{{ motionError || displayError }}</output>
  <button v-if="vectorTrack" class="focus-trace" title="聚焦变量轨迹" aria-label="聚焦变量轨迹" @click="focusTrace"><SharedIcon name="coo-focus"/></button>
</template>
<style scoped>
.focus-trace{position:absolute;top:6px;right:6px}
.display-error{position:absolute;bottom:40px;left:8px;right:8px;max-height:20%;overflow:auto;overflow-wrap:anywhere;background:var(--panel);padding:var(--space-1);border-radius:var(--radius3)}
</style>
