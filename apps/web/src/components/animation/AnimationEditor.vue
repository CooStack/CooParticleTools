<script setup>
import { computed, nextTick, ref, shallowRef, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { createProjectPayload, getProjectDefinition, parseProjectText, PARTICLE_PROJECT_EXTENSIONS } from '../../modules/projects/project-types.js';
import { getProjectRepository } from '../../services/repositories/project-repository.js';
import { consumePendingProject, getElectronShell, openProjectResult, stashPendingProject, workspaceProjectFromRoute } from '../../services/shell/electron-shell.js';
import { assetCatalog, readAsset } from '../../modules/projects/asset-catalog.ts';
import { resolveAssets, removeAssetReferences } from '../../modules/animation/assets.js';
import { compileScore, fields, id, newAnimationVariable, nextVariableName, newClip, newPath, sourceLife, vector, anchor, variableAt } from '../../modules/animation/score.js';
import { newBranch, withBranches } from '../../modules/animation/branches.js';
import { activeKeys, keysFor, lanesFor, canCurve, vectorTypes, spatial, spatialSegment, spatialControls, setSpatialControl, setVariableDefault } from '../../modules/animation/keyframes.js';
import { createPlayback, interpolatePlaybackPoints } from '../../modules/animation/playback.js';
import { animationKotlin } from '../../modules/animation/kotlin.js';
import { createAnimationCompositionPreview } from '../../modules/composition/editor/main.ts';
import { formatGeneratorVectorValue, parseGeneratorVectorLiteral } from '../../modules/generator/bindings.js';
import NumericInput from '../NumericInput.vue';
import VectorInput from '../VectorInput.vue';
import CustomSelect from '../CustomSelect.vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import SharedIcon from '../SharedIcon.vue';
import AnimationViewport from './AnimationViewport.vue';
import AnimationSpace from './AnimationSpace.vue';
import AnimationTimeline from './AnimationTimeline.vue';
import AnimationTimelineMenu from './AnimationTimelineMenu.vue';
import AnimationBindings from './AnimationBindings.vue';
import { dockTimelineBelow, mountAnimationWorkspace } from '../../modules/animation/workspace.js';
import { acceptAsset,assetDragType,placeAsset } from '../../modules/animation/drop.js';
import { clipSnapshot, duplicateClips } from '../../modules/animation/clip-edits.js';

const route=useRoute(), router=useRouter(), shell=getElectronShell(), repo=getProjectRepository();
const managed=workspaceProjectFromRoute(route), routeKey=route.fullPath;
const root=managed?.root || '';
let filePath=managed?.filePath || '', recordId=String(route.query.projectId || ''), lastSaved='', timer, clock, queue=Promise.resolve(), alive=true, revision=0;
const project=ref(null), ready=ref(false), pending=ref(false), error=ref(''), notice=ref('');
const catalog=shallowRef([]), sources=shallowRef(new Map()), loadErrors=shallowRef(new Map()), resolving=ref(false);
const tick=ref(0), playing=ref(false), selected=ref(''), assetId=ref(''), pathId=ref(''), selection=ref(null), camera=shallowRef(null);
const picker=ref(''), createType=ref('generator'), createName=ref(''), creating=ref(false);
const host=ref(null);
let observer,workspace,compactLayout;
function syncWorkspace() {
  if(!alive || !host.value?.clientWidth)return;
  const compact=host.value.clientWidth<650;
  if(workspace && compact===compactLayout)return;
  workspace?.destroy();
  compactLayout=compact;
  workspace=mountAnimationWorkspace(host.value,compact);
}
async function importDrop(ref,target) {
  error.value='';notice.value='';
  try{
    let a=project.value.assets.find(a=>a.ref===ref);
    if(!a){
      const match=f=>f.type&&(f.key===ref||f.filePath===ref);
      const item=catalog.value.find(match)||(await assetCatalog(shell,repo,root)).find(match);
      if(!alive)return;
      if(!item)throw new Error('该素材不在当前工作区内');
      a=referenceAsset(item);
    }
    assetId.value=a.id;
    if(target){
      const instance=placeAsset(project.value,a,target,score.value.starts);
      selectClip(instance.id);
      timeline.value?.showInstance(instance);
      notice.value=`已添加 ${instance.name} · ${branch.value.name}`;
    }
    if(!sources.value.has(a.id))await refresh();
  }catch(e){if(alive)error.value=e.message;}
}
const branchId=ref(''), selectedKeys=ref([]), selectedVariableId=ref(''), pointPart=ref('');
const extraClips=ref([]), clipboard=shallowRef(null);
const selectedClips=computed(()=>clip.value?[selected.value,...extraClips.value.filter(id=>project.value.clips.some(c=>c.id===id))]:[]);
let originals=new Map();
const timeline=ref(null);
const branch=computed(()=>project.value?.branches.find(b=>b.id===branchId.value));
const parentChoices=computed(()=>{
  const blocked=new Set([branchId.value]);
  const all=project.value?.branches||[];
  for(let i=0;i<all.length;i++) for(const b of all) if(blocked.has(b.parent))blocked.add(b.id);
  return all.filter(b=>!blocked.has(b.id));
});
const asset=computed(()=>project.value?.assets.find(a=>a.id===assetId.value));
const assetIcons=computed(()=>new Map(project.value.assets.map(a=>[a.id,getProjectDefinition(a.type)?.icon || 'file-code'])));
const clip=computed(()=>project.value?.clips.find(c=>c.id===selected.value));
const path=computed(()=>pathId.value==='@local'?clip.value?.localPath:project.value?.paths.find(p=>p.id===pathId.value));
const shownVariables=computed(()=>project.value?.variables.filter(v=>!v.owner||v.owner===selected.value)||[]);
const selectedVariable=computed(()=>{
  if(selectedVariableId.value)return shownVariables.value.find(v=>v.id===selectedVariableId.value);
  if(!selectedKeys.value.length)return;
  const tracks=shownVariables.value.filter(v=>activeKeys(v).some(k=>selectedKeys.value.includes(k.id)));
  return tracks.find(v=>vectorTypes.includes(v.type))||tracks[0];
});
const vectorTrack=computed(()=>vectorTypes.includes(selectedVariable.value?.type)?selectedVariable.value:null);
const spatialGuide=computed(()=>{
  if(!vectorTrack.value||selectedKeys.value.length!==1)return null;
  const segment=spatialSegment(vectorTrack.value,selectedKeys.value[0]);
  return segment&&['linear','bezier'].includes(segment.b.interpolation)?spatialControls(segment.a,segment.b):null;
});
const pointTarget=computed(()=>{
  const v=vectorTrack.value;
  if(!v)return null;
  if(v.id===selectedVariableId.value)return {id:v.id,point:parseGeneratorVectorLiteral(variableAt(v,0))};
  if(selectedKeys.value.length!==1)return null;
  for(const axis of lanesFor(v)){
    const key=keysFor(v,axis).find(k=>k.id===selectedKeys.value[0]);
    if(!key)continue;
    if(pointPart.value&&spatialGuide.value)return {id:v.id,keyId:key.id,part:pointPart.value,
      point:spatialGuide.value[pointPart.value==='outgoing'?1:2]};
    const point=parseGeneratorVectorLiteral(axis?variableAt(v,key.tick):key.value);
    if(axis)point[axis]=Number(key.value);
    return {id:v.id,keyId:key.id,axis,point};
  }
  return null;
});
const node=computed(()=>path.value?.anchors[selection.value?.index??0]);
const sourceFields=computed(()=>clip.value ? fields(project.value.assets.find(a=>a.id===clip.value.asset), sources.value.get(clip.value.asset)):[]);
const score=computed(()=>project.value ? compileScore(project.value,sources.value):{errors:[],entries:[]});
const selectedEntry=computed(()=>score.value.entries.find(e=>e.clip.id===selected.value));
const inside=ref(false), members=ref([]), space=ref(null);
const picking=ref(false), pickCancel=ref(null), projectSettings=ref(false);
function cancelPick(){
  if(!picking.value)return;
  picking.value=false;
  nextTick(()=>space.value?.follow?.focusPicker());
}
async function togglePick(){
  if(picking.value)return cancelPick();
  stop();
  picking.value=true;
  workspace?.api.getPanel('timeline')?.api.setActive();
  await nextTick();
  pickCancel.value?.focus({preventScroll:true});
}
async function followClip(sourceId,targetId){
  stop();
  selectClip(sourceId);
  if(inside.value){inside.value=false;members.value=[];}
  await nextTick();
  const follow=space.value?.follow;
  if(selected.value!==sourceId || !follow?.canSwitch)return;
  if(!targetId)return togglePick();
  follow.pick(targetId);
  timeline.value?.focusTrack();
}
function seekEdit(time){
  stop();seek(time);timeline.value?.revealTick(tick.value);
}
watch([selected, members, inside, tick, project, space],()=>{picking.value=false;});
const timelineTip=computed(()=>{
  if(!project.value.clips.length)return project.value.assets.length ? '把素材拖到轨道上，或选中素材后点「放到播放头」。' : '从「素材」引用已有项目，或点 ＋ 新建。';
  if(selectedKeys.value.length)return selectedVariable.value && canCurve(selectedVariable.value) ? '拖动菱形调整关键帧，右键选择过渡方式。' : '拖动菱形调整时间，右键管理关键帧。';
  if(selectedVariable.value&&!selectedVariable.value.external)return '双击曲线空白处加帧，拖动菱形调整时间。';
  if(members.value.length)return '右键成员可原地脱离；移动播放头，再拖动视口中的轴打帧。';
  if(clip.value)return '拖螺旋到目标片段即可跟随 · 拖两端裁剪 · Alt 拖动复制 · 右键设置路径和变量';
  return '点片段编辑 · 空格播放 · Alt + 滚轮缩放';
});
const displayTarget=computed(()=>{
  if(!inside.value || members.value.length!==1 || renderedTick.value!==tick.value || playing.value)return null;
  const n=live.value?.nodes?.find(n=>n.id===members.value[0]);
  return n && {member:n.id,point:n.worldPosition};
});
function leaveMembers(){
  if(members.value.length===1 && space.value?.parents.length)members.value=[space.value.parents.at(-1).id];
  else if(members.value.length)members.value=[];
  else inside.value=false;
}
watch(selected,()=>{inside.value=false;members.value=[];},{flush:'sync'});
function enterMembers(ids){
  if(selectedEntry.value?.asset?.type!=='display'||!selectedEntry.value.source)return;
  stop();pickKeys([]);inside.value=true;members.value=ids;
  workspace?.api.getPanel('properties')?.api.setActive();
}
function pickDisplay({clipId,id,event}){
  if(!clipId)return;
  if(selected.value!==clipId)selectClip(clipId);
  workspace?.api.getPanel('properties')?.api.setActive();
  if(event.type==='dblclick'||event.type==='contextmenu'||inside.value){
    const ids=new Set(members.value);
    if(event.type==='click'&&event.shiftKey){
      if(ids.has(id))ids.delete(id);else ids.add(id);
      enterMembers([...ids]);
    }else if(event.type!=='contextmenu'||!ids.has(id))enterMembers([id]);
    if(event.type==='contextmenu')nextTick(()=>space.value?.context(event));
  }
}
const memberTracks=computed(()=>{
  if(!clip.value)return [];
  const edited=clip.value.members||{};
  const ids=new Set([...members.value,...Object.keys(edited)]);
  return Array.from(ids,id=>{
    const m=edited[id];
    const times=new Set([...(m?.keys||[]),...(m?.bindings||[]),...(m?.overrides||[])].map(k=>k.tick+selectedEntry.value.start));
    return {id,name:space.value?.names.get(id)||id,times:[...times],active:members.value.includes(id)};
  });
});
const end=computed(()=>Math.max(1,project.value?.previewEnd || 100,...score.value.entries.map(e=>Number.isFinite(e.end)?e.end:0),
  ...score.value.entries.map(e=>e.release && Number.isFinite(e.stop)?e.stop+e.release:0),
  ...Array.from(score.value.finishes?.values()||[],t=>Number.isFinite(t)?t:0),
  ...(project.value?.variables||[]).flatMap(v=>activeKeys(v).map(k=>Number.isSafeInteger(k.tick)?k.tick:0))));
const choices=computed(()=>catalog.value.filter(f=>f.type));
const frame=shallowRef({points:[],instances:[]}), sim=shallowRef(null), renderedTick=ref(-1);
const smoothFrame=ref(false);
const live=computed(()=>frame.value.instances.find(i=>i.id===selected.value));
const invalidAssets=computed(()=>project.value?.assets.filter(a=>loadErrors.value.has(a.id))||[]);
const diagnostics=computed(()=>[...new Set([...invalidAssets.value.map(a=>loadErrors.value.get(a.id)),...score.value.errors])]);
const viewKey=()=>`cpa:view:${filePath||recordId||routeKey}`;
function restoreView() {
  const v=JSON.parse(sessionStorage.getItem(viewKey()) || '{}');
  tick.value=v.tick??0; selected.value=v.selected||''; assetId.value=v.asset||''; pathId.value=v.path||'';
  selection.value=v.selection||null; camera.value=v.camera||null;
  branchId.value=clip.value?.branch || project.value.branches.find(b=>b.id===v.branch)?.id || project.value.branches[0].id;
}
function remember() {
  if (ready.value) sessionStorage.setItem(viewKey(),JSON.stringify({tick:tick.value,selected:selected.value,branch:branchId.value,asset:assetId.value,path:pathId.value,selection:selection.value,camera:camera.value}));
}
function stop() {clearInterval(clock); playing.value=false;smoothFrame.value=false;}
function seek(t) {tick.value=Math.max(0,Math.min(2147483647,Math.trunc(t)||0));}
function play(restart=false,direction=0) {
  picking.value=false;
  if (playing.value&&!restart&&!direction) return stop();
  stop(); if (restart) seek(0);
  if(direction<0&&tick.value===0)return;
  const beyondPreview=tick.value>=end.value;
  playing.value=true; clock=setInterval(()=>{
    seek(tick.value+(direction||1));timeline.value?.revealTick(tick.value);
    if(direction<0?tick.value===0:tick.value>=(beyondPreview?2147483647:end.value))stop();
  },50);
}
function viewportKey(e){
  if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest('button,input,textarea,select,[contenteditable=true]'))return;
  if(e.key===' '){if(!e.repeat)play();}
  else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    stop();seek(tick.value+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?5:1));
    timeline.value?.revealTick(tick.value);
  }else return;
  e.preventDefault();e.stopPropagation();
}
const editingTime=ref(false);
let previewRequest=0;
function render() {
  previewRequest=0;
  if (!sim.value || editingTime.value || !alive) return;
  const deadline=performance.now()+7;
  try {
    const next=sim.value.seek(tick.value,()=>performance.now()>=deadline);
    if(next){
      smoothFrame.value=playing.value && renderedTick.value>=0 && renderedTick.value+1===tick.value;
      frame.value=smoothFrame.value?{...next,points:interpolatePlaybackPoints(next.points,frame.value.points)}:next;
      renderedTick.value=tick.value;
    }
    else queuePreview();
  }
  catch(e){error.value=`预览失败：${e.message}`;stop();frame.value={points:[],instances:[]};}
}
function queuePreview(){if(!previewRequest && !editingTime.value)previewRequest=requestAnimationFrame(render);}
watch([sim,tick],queuePreview);
// 素材在 refresh 时整体替换；拖动中只更新编排，不遍历素材树或重演粒子。
function rebuildPreview(){
  if(ready.value&&!editingTime.value){renderedTick.value=-1;sim.value=createPlayback(project.value,score.value,createAnimationCompositionPreview);}
}
watch(()=>ready.value&&!editingTime.value?project.value:null,rebuildPreview,{deep:true});
watch(sources,rebuildPreview);
function selectClip(key) {
  extraClips.value=[];
  pickKeys([]);
  selected.value=key; assetId.value=clip.value?.asset||''; pathId.value=clip.value?.localPath?'@local':clip.value?.path||''; selection.value=null;
  if(clip.value) branchId.value=clip.value.branch;
}
function selectClips(ids, primary=ids[0]) {
  if(!ids.length){selectBranch(branchId.value);return;}
  selectClip(primary);
  extraClips.value=ids.filter(id=>id!==primary);
}
function selectBranch(key) { branchId.value=key; selected.value=''; extraClips.value=[];pickKeys([]);pathId.value='';selection.value=null; }
function branchDropBase(id,parent) {
  const p=project.value,b=p.branches.find(b=>b.id===id);
  if(!b?.parent||!parent)return Infinity;
  if(parent===b.parent)return score.value.starts.get(id)-(b.delay||0);
  const branches=p.branches.map(item=>item===b?{...item,parent,delay:0}:item);
  const candidate=compileScore({...p,branches},sources.value);
  return candidate.errors.some(issue=>!score.value.errors.includes(issue))?Infinity:candidate.starts.get(id);
}
function reparent(id,parent,wanted=score.value.starts.get(id)) {
  const b=project.value.branches.find(b=>b.id===id),earliest=branchDropBase(id,parent);
  if(!Number.isFinite(earliest)){notice.value='无法移动：目标分支的时间或依赖无效';return;}
  Object.assign(b,{parent,delay:Math.max(0,wanted-earliest)});
}
function addBranch(child=false,after='') {
  const parent=child?branchId.value:(branch.value?.parent||branchId.value);
  insertBranch(parent,tick.value,after);
}
function insertBranch(parent,t,after=''){
  const b=newBranch(`分支 ${project.value.branches.length+1}`,parent,after);
  if(!after)b.delay=Math.max(0,t-(score.value.starts.get(parent)||0));
  timeline.value?.reveal(parent);
  project.value.branches.push(b);selectBranch(b.id);
}
const deletion=ref(null),deleteDialog=ref(null);
const assetMenu=shallowRef(null);
function openAssetMenu(e,a){
  assetId.value=a.id;
  assetMenu.value={asset:a,x:e.clientX,y:e.clientY,button:e.currentTarget};
}
function closeAssetMenu(){
  assetMenu.value?.button.focus({preventScroll:true});assetMenu.value=null;
}
async function requestDeleteAssets(assets){
  closeAssetMenu();
  if(!assets.length||deletion.value||pending.value||resolving.value)return;
  const ids=new Set(assets.map(a=>a.id));
  const count=project.value.clips.filter(c=>ids.has(c.asset)).length;
  if(!count)return deleteAssets(ids);
  deletion.value={assets,ids,count};
  await nextTick();deleteDialog.value?.showModal();
}
function deleteAssets(ids){
  removeAssetReferences(project.value,ids,score.value);
  if(selected.value&&!clip.value)selectBranch(branchId.value);
  if(ids.has(assetId.value))assetId.value='';
  sources.value=new Map([...sources.value].filter(([id])=>!ids.has(id)));
  error.value='';notice.value=`已删除 ${ids.size} 个素材引用`;
}
async function requestDeleteBranch(key){
  const p=project.value,b=p.branches.find(b=>b.id===key);if(!b?.parent)return;
  const ids=new Set([key]);
  for(let size=-1;size!==ids.size;){size=ids.size;for(const child of p.branches)if(ids.has(child.parent))ids.add(child.id);}
  const clips=new Set(p.clips.filter(c=>ids.has(c.branch)).map(c=>c.id));
  const refs=new Set([...Array.from(ids,id=>'branch:'+id),...Array.from(clips,id=>'clip:'+id)]);
  const states=new Set(Array.from(clips,id=>'state:'+id));
  const dependents=[...p.branches.filter(b=>!ids.has(b.id)&&(refs.has(b.after)||states.has(b.condition?.source))),
    ...p.clips.filter(c=>!clips.has(c.id)&&(clips.has(c.link?.clip)||c.writes.some(w=>w.mode==='drive'&&states.has(w.driver))))];
  deletion.value={ids,clips,b,dependents:dependents.map(d=>d.name)};
  await nextTick();deleteDialog.value?.showModal();
}
function confirmDelete(){
  if(deletion.value.assets){deleteAssets(deletion.value.ids);deleteDialog.value.close();return;}
  const {ids,clips,b,dependents}=deletion.value;if(dependents.length)return;
  project.value.branches=project.value.branches.filter(b=>!ids.has(b.id));
  project.value.clips=project.value.clips.filter(c=>!clips.has(c.id));
  project.value.variables=project.value.variables.filter(v=>!clips.has(v.owner));
  selectBranch(b.parent);deleteDialog.value.close();
}
function deleteClip(key) {deleteClips([key]);}
function deleteClips(ids) {
  const p=project.value,keys=new Set(ids),states=new Set(ids.map(id=>`state:${id}`));
  const users=[...p.branches.filter(b=>states.has(b.condition?.source)),
    ...p.clips.filter(c=>!keys.has(c.id) && c.writes.some(w=>w.mode==='drive'&&states.has(w.driver)))];
  if(users.length){notice.value=`请先解除运行状态引用：${users.map(u=>u.name).join('、')}`;return false;}
  const {starts,entries}=score.value,waits=p.branches.filter(b=>b.after?.startsWith('clip:')&&keys.has(b.after.slice(5)));
  const delays=waits.map(b=>starts.get(b.id)-(b.parent?starts.get(b.parent):0));
  const followers=entries.filter(e=>!keys.has(e.clip.id)&&keys.has(e.clip.link?.clip));
  if([...delays,...followers.map(e=>e.start-starts.get(e.clip.branch))].some(n=>!Number.isSafeInteger(n)||n<0)){
    notice.value='请先解除无效的实例或分支依赖';return false;
  }
  for(const {clip:c,start} of followers){
    const offset=start-starts.get(c.branch);c.end=offset+c.end-c.start;c.start=offset;delete c.link;
  }
  waits.forEach((b,n)=>Object.assign(b,{after:'',delay:delays[n]}));
  p.clips=p.clips.filter(c=>!keys.has(c.id));
  p.variables=p.variables.filter(v=>!keys.has(v.owner));
  if(keys.has(selected.value))selectBranch(branchId.value);
  else extraClips.value=extraClips.value.filter(id=>!keys.has(id));
  if(waits.length)notice.value=`已删除实例，保留 ${waits.length} 个后续分支的启动时间`;
  return true;
}
function detachClip(c) {
  const e=score.value.entries.find(e=>e.clip.id===c.id), duration=c.end-c.start;
  if(Number.isFinite(e?.start)){c.start=e.start-score.value.starts.get(c.branch);c.end=c.start+duration;}
  delete c.link;
}
function placeClips(ids, primary, to, at, copy=false){
  const old=score.value,entries=old.entries.filter(e=>ids.includes(e.clip.id));
  const anchor=entries.find(e=>e.clip.id===primary);
  if(!anchor||entries.length!==ids.length)return;
  const delta=at-anchor.start;
  if(!copy&&!delta&&anchor.clip.branch===to)return;
  const placements=new Map(entries.map(e=>[e.clip.id,{branch:to===anchor.clip.branch?e.clip.branch:to,start:e.start+delta}]));
  if(copy){
    const snapshot=clipSnapshot(project.value,entries,ids);
    if(snapshot)pasteClips(snapshot,placements,primary);
    return;
  }
  const byId=new Map(old.entries.map(e=>[e.clip.id,e]));
  const clips=project.value.clips.map(c=>{
    const dest=placements.get(c.id);
    if(!dest)return c;
    const origin=old.starts.get(dest.branch),source=byId.get(c.link?.clip);
    let linkTick=Infinity;
    if(source&&dest.branch===c.branch){
      const sourceDest=placements.get(source.clip.id),target=source.clip;
      const start=sourceDest?.start??source.start,limit=old.limits.get(sourceDest?.branch??target.branch);
      const duration=c.link.edge==='start'?0:target.autoStop?target.end-target.start:
        target.lifetime??sourceLife(source.asset,source.source);
      linkTick=Math.min(start+duration,limit??Infinity);
    }
    const base=Number.isFinite(linkTick)&&dest.start>=linkTick?Math.max(origin,linkTick):origin;
    const start=dest.start-base,moved={...c,branch:dest.branch,start,end:start+c.end-c.start};
    if(!Number.isFinite(linkTick)||dest.start<linkTick)delete moved.link;
    return moved;
  });
  const candidate=compileScore({...project.value,clips},sources.value);
  const issue=candidate.errors.find(msg=>!old.errors.includes(msg));
  const invalid=candidate.entries.some(e=>{
    const dest=placements.get(e.clip.id);return dest&&(e.start!==dest.start||e.start>=e.limit);
  });
  if(issue||invalid){notice.value=`无法移动：${issue||'目标位置超出分支范围或影响启动依赖'}`;return;}
  project.value.clips=clips;selectClips(ids,primary);
  timeline.value?.reveal(to);
}
function pasteClips(snapshot,placements,primary){
  const p=project.value;
  if(snapshot.clips.some(({clip:c})=>!p.assets.some(a=>a.id===c.asset)||(c.path&&!p.paths.some(path=>path.id===c.path)))){
    notice.value='无法粘贴：引用的素材或公共路径已删除';return;
  }
  const result=duplicateClips(snapshot,placements,score.value);
  if(!result){notice.value='无法放置：所选实例超出目标分支的时间范围';return;}
  const {clips,variables}=result, next={...p,clips:[...p.clips,...clips],variables:[...p.variables,...variables]};
  const schedule=compileScore(next,sources.value);
  const expected=new Map(clips.map((c,i)=>[c.id,placements.get(snapshot.clips[i].clip.id).start]));
  if(schedule.entries.some(e=>expected.has(e.clip.id)&&(e.start!==expected.get(e.clip.id)||e.start>=e.limit))||
    schedule.errors.some(msg=>!score.value.errors.includes(msg)&&!msg.includes('找不到素材'))){
    notice.value='无法放置：实例的变量或启动依赖无效';return;
  }
  p.clips=next.clips;p.variables=next.variables;
  selectClips(clips.map(c=>c.id),clips[snapshot.clips.findIndex(({clip})=>clip.id===primary)].id);
  timeline.value?.showInstance(clip.value);
}
function clipCommand(cmd, arg, at){
  if(cmd==='paste'){
    const snapshot=clipboard.value,base=score.value.starts.get(arg);
    if(!snapshot||!Number.isFinite(base))return;
    const start=Math.max(base,at);
    pasteClips(snapshot,new Map(snapshot.clips.map(({clip,start:t})=>[clip.id,{branch:arg,start:start+t-snapshot.start}])),snapshot.clips[0].clip.id);
  }else if(cmd==='cut'||cmd==='copy'){
    const snapshot=clipSnapshot(project.value,score.value.entries,arg);
    if(snapshot&&(cmd==='copy'||deleteClips(arg)))clipboard.value=snapshot;
  }else if(cmd==='delete')deleteClips(arg);
}
function keyRows(){
  return project.value.variables.flatMap(v=>lanesFor(v).flatMap(axis=>keysFor(v,axis).map(k=>({v,axis,k}))));
}
function pickKeys(keys){
  selectedVariableId.value='';pointPart.value='';selectedKeys.value=keys;
}
function selectVariable(v,keepPoint=false){
  if(keepPoint&&selectedVariable.value?.id===v.id)return;
  pickKeys([]);
  selectedVariableId.value=v.id;
}
function selectKey(v,k,toggle=false,keep=false) {
  selectedVariableId.value='';pointPart.value='';
  if(toggle)selectedKeys.value=selectedKeys.value.includes(k.id)?selectedKeys.value.filter(id=>id!==k.id):[...selectedKeys.value,k.id];
  else if(!keep)selectedKeys.value=[k.id];
  originals=new Map(keyRows().filter(r=>selectedKeys.value.includes(r.k.id)).map(({k})=>[k.id,{tick:k.tick,value:k.value}]));
  stop();seek(k.tick);
}
function addKey(v,t=tick.value,axis=lanesFor(v)[0]) {
  if(v.external)return;
  const list=keysFor(v,axis);let k=list.find(k=>k.tick===t);
  if(!k){
    const value=variableAt(v,t);
    k={id:id(),tick:t,value:axis?parseGeneratorVectorLiteral(value)[axis]:value,...(spatial(v)&&{interpolation:'linear'})};list.push(k);
  }
  selectKey(v,k);
}
function editKey(v,key,t,value) {
  const row=keyRows().find(r=>r.v===v&&r.k.id===key),k=row?.k;
  if(!k || !Number.isSafeInteger(t) || t<0 || t>=2147483647)return;
  if(!keysFor(v,row.axis).some(other=>other!==k && other.tick===t))k.tick=t;
  k.value=value;selectKey(v,k,false,true);
}
function selectViewportKey(ids){
  const v=vectorTrack.value;
  if(!v)return;
  const axis=pointTarget.value?.axis;
  const rows=lanesFor(v).flatMap(axis=>keysFor(v,axis).filter(k=>ids.includes(k.id)).map(k=>({axis,k})));
  const row=rows.find(row=>row.axis===axis)||rows[0];
  if(row)selectKey(v,row.k);
}
function selectMovePoint(v,key,part=''){
  if(key){selectKey(v,key);pointPart.value=part;}
  else{selectVariable(v);stop();seek(0);}
  workspace?.api.getPanel('preview')?.api.setActive();
}
function movePoint(target,point){
  if(target!==pointTarget.value || ![point.x,point.y,point.z].every(Number.isFinite))return;
  const v=vectorTrack.value;
  if(!target.keyId)setVariableDefault(v,formatGeneratorVectorValue(v.type,point));
  else if(target.part)setSpatialControl(v,target.keyId,target.part,point);
  else{
    const key=keysFor(v,target.axis).find(k=>k.id===target.keyId);
    if(key)key.value=target.axis?Number(point[target.axis].toPrecision(9)):formatGeneratorVectorValue(v.type,point);
  }
}
function shiftKeys(v,axis,k,oldTick,dt,dy){
  const rows=keyRows().filter(r=>originals.has(r.k.id));
  if(!rows.length)return;
  dt=Math.max(-Math.min(...rows.map(r=>originals.get(r.k.id).tick)),dt);
  if(rows.some(r=>keysFor(r.v,r.axis).some(other=>!originals.has(other.id)&&other.tick===originals.get(r.k.id).tick+dt)))return;
  for(const r of rows){
    const o=originals.get(r.k.id);r.k.tick=o.tick+dt;
    if(r.v!==v || r.axis!==axis || !dy){r.k.value=o.value;continue;}
    const val=Number(o.value)+dy;
    r.k.value=v.type==='Long'?String(Math.max(Number.MIN_SAFE_INTEGER,Math.min(Number.MAX_SAFE_INTEGER,Math.round(val)))):
      v.type==='Int'?Math.max(-2147483648,Math.min(2147483647,Math.round(val))):Number(val.toPrecision(9));
  }
  seek(oldTick+dt);
}
function removeKeys(){
  const active=selectedVariable.value;
  for(const v of project.value.variables){
    const lists=lanesFor(v).map(axis=>keysFor(v,axis));
    if(lists.some(list=>list.length&&list.every(k=>selectedKeys.value.includes(k.id))))v.value=variableAt(v,0);
    for(const list of lists)for(let i=list.length-1;i>=0;i--)if(selectedKeys.value.includes(list[i].id))list.splice(i,1);
  }
  if(active)selectVariable(active);
  else pickKeys([]);
}
function interpolate(mode){
  for(const {v,k} of keyRows())if(selectedKeys.value.includes(k.id)&&canCurve(v))k.interpolation=mode;
}
function selectPath(key) {pickKeys([]);pathId.value=key;selection.value=null;}
function usePath(key) {
  if(clip.value){
    if(key==='@local'){
      if(!clip.value.localPath){
        clip.value.localPath=clip.value.savedLocalPath||(path.value?{...JSON.parse(JSON.stringify(path.value)),id:id(),name:'临时路径'}:newPath('临时路径'));
        if(!clip.value.savedLocalPath){
          const span=clip.value.end-clip.value.start;
          clip.value.pathStart=Math.min(clip.value.pathStart,span-1);
          clip.value.pathEnd=Math.min(clip.value.pathEnd,span);
        }
        delete clip.value.savedLocalPath;
      }
      clip.value.path='';
    }else{
      // Keep the private route available when auditioning a public path.
      if(clip.value.localPath){clip.value.savedLocalPath=clip.value.localPath;delete clip.value.localPath;}
      clip.value.path=key;
    }
  }
  selectPath(key);
}
function addPath() {
  const p=newPath(`路径 ${project.value.paths.length+1}`);
  project.value.paths.push(p);usePath(p.id);
}
async function instanceAction(cmd,key){
  selectClip(key);const c=clip.value;if(!c)return;
  if(cmd==='delete'){deleteClip(key);return;}
  if(cmd==='local')usePath('@local');
  if(cmd==='public')addPath();
  let created;
  if(cmd==='variable'){
    created=newAnimationVariable(nextVariableName(project.value.variables),c.id);
    project.value.variables.push(created);
  }
  workspace?.api.getPanel(cmd==='local'||cmd==='public'?'anchors':'bindings')?.api.setActive();
  if(created){
    await nextTick();
    const input=workspace?.api.getPanel('bindings')?.group.element.querySelector(`[data-variable="${created.id}"] input`);
    input?.focus();input?.select();
  }
}
function addClip() {
  if (!asset.value) return;
  const c=newClip(asset.value);c.branch=branchId.value;project.value.clips.push(c);selectClip(c.id);
}
const placementHint=computed(()=>{
  const start=score.value.starts?.get(branchId.value);
  if(!Number.isFinite(start))return '先选择有启动时间的分支。';
  if(tick.value<start)return `当前分支从 ${start} t 开始，请后移播放头。`;
  if(tick.value>=(score.value.limits.get(branchId.value)??Infinity))return '播放头已超出分支，请移回分支内。';
  return '';
});
function placeAtHead(){
  if(!asset.value||placementHint.value)return;
  stop();
  importDrop(asset.value.ref,{branch:branchId.value,mode:'at',tick:tick.value});
}
async function refresh() {
  const n=++revision;
  resolving.value=true;
  try{
    const list=await assetCatalog(shell,repo,root);
    const result=await resolveAssets(project.value,list,shell,repo);
    if(!alive||n!==revision)return;
    catalog.value=list;sources.value=result.sources;loadErrors.value=result.errorsById;
    if(!list.some(f=>f.key===picker.value&&f.type))picker.value=list.find(f=>f.type)?.key||'';
  }finally{if(n===revision)resolving.value=false;}
}
function referenceAsset(item) {
  let a=project.value.assets.find(a=>a.ref===item.key);
  if(!a){a={id:id(),ref:item.key,type:item.type,name:item.name};project.value.assets.push(a);}
  return a;
}
function attach(item,replace=false) {
  if(!item)return;
  if(replace && asset.value) {
    if(item.type!==asset.value.type)throw new Error('重新定位的素材类型不匹配。');
    Object.assign(asset.value,{ref:item.key,name:item.name});
  } else {
    assetId.value=referenceAsset(item).id;
  }
  return refresh();
}
async function createAsset() {
  const name=createName.value.trim(), type=createType.value;
  if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))throw new Error('素材名称必须是 Kotlin 标识符。');
  const owner=catalog.value.find(f=>f.filePath===filePath);
  const packageName=owner?.packageName||project.value.packageName||'cn.coostack.effects';
  const payload=createProjectPayload(type,name,{packageName,mapping:project.value.mapping});
  let key;
  if(root) {
    if(!owner)throw new Error('当前动画不在绑定工作区内。');
    const result=await shell.createParticleWorkspaceProject({root,modulePath:owner.modulePath,packageName,type,name,text:JSON.stringify(payload,null,2)});
    if(!result.ok)throw new Error(result.message);
    key=result.filePath;
    window.dispatchEvent(new Event('coo-particle-workspace-refresh'));
  } else {
    let file='';
    if(shell) {
      const r=await shell.saveProjectFile({forceDialog:true,defaultPath:name+PARTICLE_PROJECT_EXTENSIONS[type],text:JSON.stringify(payload,null,2)});
      if(r.canceled)return;if(!r.ok)throw new Error(r.message); file=r.filePath;
    }
    key=(await repo.save({tool:type,name,payload,filePath:file})).id;
  }
  await refresh();await attach(catalog.value.find(f=>f.key===key||f.filePath===key));
  creating.value=false;createName.value='';
}
async function openAsset(a) {
  const item=catalog.value.find(f=>f.key===a.ref);
  if(!item)throw new Error('素材引用已失效，请重新定位。');
  if(!await save())return;
  remember();
  const back={ route:routeKey, name:project.value.projectName, file:filePath, record:recordId, assetFile:item.filePath||'', assetRecord:item.record||'', type:a.type };
  sessionStorage.setItem('cpa:return',JSON.stringify(back));
  if(item.filePath&&shell&&!item.record) await openProjectResult(router,await shell.readTextFile(item.filePath));
  else {
    const {payload}=await readAsset(item,shell,repo);
    stashPendingProject({projectType:a.type,projectId:item.record,filePath:item.filePath,name:a.name,text:JSON.stringify(payload)});
    await router.push({name:a.type,query:{projectId:item.record,shellOpen:String(Date.now())}});
  }
}
async function run(fn) {
  if(pending.value)return;
  pending.value=true;error.value='';notice.value='';
  try{await fn();}catch(e){error.value=e.message;}finally{pending.value=false;}
}
function save() {
  clearTimeout(timer);
  if(!ready.value)return Promise.resolve(true);
  const text=JSON.stringify(project.value,null,2);
  queue=queue.then(async()=>{
    if(text===lastSaved)return true;
    const p=JSON.parse(text);
    if(filePath && shell) {
      const r=await shell.saveProjectFile({filePath,text});if(!r.ok)throw new Error(r.message||'保存失败');
    }
    if(recordId || !filePath) recordId=(await repo.save({id:recordId||undefined,tool:'animation',name:p.projectName,filePath,payload:p})).id;
    lastSaved=text;return true;
  }).catch(e=>{error.value=e.message;return false;});
  return queue;
}
function download(text,name) {
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function manualSave() {
  if(await save()){if(!shell)download(JSON.stringify(project.value,null,2),`${project.value.projectName}.cpa`);notice.value='已保存';}
}
async function exportCode() {
  if(!await save())return;
  await refresh();
  if(diagnostics.value.length)throw new Error(diagnostics.value[0]);
  const owner=root && catalog.value.find(f=>f.filePath===filePath);
  const code=animationKotlin(project.value,sources.value,owner);
  if(root) {
    let r=await shell.exportWorkspaceKotlin(filePath,code,{overwrite:false});
    if(r.conflict){
      const ans=await shell.confirmWorkspaceOverwrite(filePath);
      if(!['once','all'].includes(ans.choice))return;
      r=await shell.exportWorkspaceKotlin(filePath,code,{overwrite:true});
    }
    if(!r.ok)throw new Error(r.message);
  } else download(code,`${project.value.projectName}.kt`);
  notice.value='已导出 Kotlin';
}
function closeRequest(e) {
  e.detail.respondWith(save().then(ok=>({ok,handled:true,dirty:!ok,autoSaved:ok,message:ok?'':error.value})));
}
function command(e) {
  const action=e.detail?.type;
  if(!['save-project','save-as-project','export-kotlin'].includes(action))return;
  e.preventDefault();
  if(action==='export-kotlin')return void run(exportCode);
  if(action==='save-project'||!shell)return void run(manualSave);
  void run(async()=>{
    const result=await shell.saveProjectFile({forceDialog:true,defaultPath:`${project.value.projectName}.cpa`,text:JSON.stringify(project.value,null,2)});
    if(result.canceled)return;
    if(!result.ok)throw new Error(result.message||'另存失败');
    if(!root) {
      filePath=result.filePath;
      sessionStorage.setItem(`cpa:location:${routeKey}`,JSON.stringify({filePath,recordId}));
    }
    notice.value='已另存';
  });
}
async function leave(){stop();remember();return save();}
onBeforeRouteLeave(leave);onBeforeRouteUpdate(leave);
const history=[];
let historyIndex=-1;
function rememberEdit(){
  const snapshot=JSON.stringify(project.value);
  if(history[historyIndex]===snapshot)return;
  history.splice(historyIndex+1);
  history.push(snapshot);
  if(history.length>80)history.shift();
  historyIndex=history.length-1;
}
function historyStep(delta){
  if(editingTime.value||pending.value)return;
  rememberEdit();
  const next=historyIndex+delta;if(next<0||next>=history.length)return;
  const restored=JSON.parse(history[next]),reload=JSON.stringify(restored.assets)!==JSON.stringify(project.value.assets);
  stop();historyIndex=next;project.value=restored;
  if(!clip.value)selected.value='';
  extraClips.value=[];
  branchId.value=clip.value?.branch||branch.value?.id||restored.branches[0]?.id||'';
  if(!asset.value)assetId.value='';
  if(!path.value){pathId.value='';selection.value=null;}
  selectedKeys.value=selectedKeys.value.filter(id=>keyRows().some(row=>row.k.id===id));
  if(reload)void run(refresh);
  notice.value=delta<0?'已撤销':'已重做';
}
function editorKey(e){
  if(!ready.value||e.defaultPrevented||e.isComposing||deletion.value||editingTime.value||e.altKey)return;
  const element=e.target;
  if(!host.value?.contains(element)&&element!==document.body)return;
  if(element.closest?.('input,textarea,select,[contenteditable=true],[role=textbox],[role=dialog]'))return;
  const key=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  if(key==='escape'&&picking.value)cancelPick();
  else if(key==='escape'&&inside.value)leaveMembers();
  else if(key==='delete'&&inside.value)return;
  else if(mod && (key==='z'||key==='y'))historyStep(key==='y'||e.shiftKey?1:-1);
  else if(!mod && !e.shiftKey && key==='delete' && !e.repeat && element.closest?.('[data-animation-panel="timeline"],[data-animation-panel="properties"],[data-animation-panel="instances"]')){
    if(selectedKeys.value.length)removeKeys();
    else if(clip.value)deleteClips(selectedClips.value);
    else if(branch.value?.parent)void requestDeleteBranch(branchId.value);
    else return;
  }else return;
  e.preventDefault();e.stopPropagation();
}
watch(()=>editingTime.value?null:project.value,p=>{
  clearTimeout(timer);
  if(p&&ready.value){rememberEdit();timer=setTimeout(save,350);}
},{deep:true});
onMounted(async()=>{
  try {
    const pending=consumePendingProject('animation',String(route.query.shellOpen||route.query.shellNew||''));
    const saved=JSON.parse(sessionStorage.getItem(`cpa:location:${routeKey}`)||'{}');
    filePath=pending?.filePath||filePath||saved.filePath||'';recordId=pending?.projectId||recordId||saved.recordId||'';
    let p;
    if(pending?.text)p=parseProjectText(pending.text,filePath).payload;
    else if(filePath&&shell){const r=await shell.readTextFile(filePath,{addToRecent:false});if(!r.ok)throw new Error(r.message);p=parseProjectText(r.text,filePath).payload;}
    else if(recordId){const r=await repo.get('animation',recordId);if(!r)throw new Error('动画项目不存在');p=r.payload;}
    else p=createProjectPayload('animation','NewAnimation');
    if(p.schemaVersion!==1 || !['assets','paths','clips','variables'].every(k=>Array.isArray(p[k])))throw new Error('不支持的动画文件格式');
    sessionStorage.setItem(`cpa:location:${routeKey}`,JSON.stringify({filePath,recordId}));
    lastSaved=JSON.stringify(p,null,2);project.value=withBranches(p);
    for(const v of project.value.variables)for(const k of [...v.keys,...Object.values(v.axisKeys||{}).flat()])if(!k.id)k.id=id();
    restoreView();await refresh();if(!alive)return;rememberEdit();ready.value=true;
    await nextTick();if(!alive)return;
    syncWorkspace();observer=new ResizeObserver(syncWorkspace);observer.observe(host.value);
    window.addEventListener('pagehide',remember);
    window.addEventListener('keydown',editorKey);
    window.addEventListener('coo-project-close-request',closeRequest);window.addEventListener('coo-shell-command',command);
  }catch(e){error.value=e.message;}
});
onBeforeUnmount(()=>{observer?.disconnect();workspace?.destroy();alive=false;stop();cancelAnimationFrame(previewRequest);clearTimeout(timer);window.removeEventListener('pagehide',remember);window.removeEventListener('keydown',editorKey);window.removeEventListener('coo-project-close-request',closeRequest);window.removeEventListener('coo-shell-command',command);});
</script>
<template>
  <main ref="host" class="animation-editor">
    <header class="animation-header"><SharedIcon class="project-icon" name="coo-animation"/><strong>Animation</strong><span>{{ project?.projectName }}</span><small>{{ notice }}</small>
      <button title="时间线独占底行" aria-label="时间线独占底行" @click="dockTimelineBelow(workspace)" :disabled="!ready"><SharedIcon name="panels-top-left" style="transform:rotate(180deg)"/></button>
      <button title="重置工作区布局" aria-label="重置工作区布局" :disabled="!ready" @click="workspace?.requestReset()"><SharedIcon name="panels-top-left"/></button>
      <button title="保存 Animation" aria-label="保存 Animation" :disabled="!ready" @click="run(manualSave)"><SharedIcon name="save"/></button>
      <button title="导出 Kotlin" aria-label="导出 Kotlin" :disabled="!ready" @click="run(exportCode)"><SharedIcon name="download"/></button></header>
    <div v-if="error||diagnostics.length" class="issues" role="alert">{{ [error,...diagnostics].filter(Boolean).join('\n') }}</div>
    <template v-if="ready">
      <dialog v-if="deletion" ref="deleteDialog" class="delete-dialog" @close="deletion=null" aria-labelledby="animation-delete-title">
        <template v-if="deletion.assets">
          <strong id="animation-delete-title">{{ deletion.assets.length===1?`删除「${deletion.assets[0].name}」的素材引用？`:`清除 ${deletion.assets.length} 个失效素材引用？` }}</strong>
          <p>时间线中有 {{ deletion.count }} 个实例使用了所选素材。确认后将一并删除这些实例，并解除其他节点对它们的依赖。素材源文件会保留。</p>
        </template>
        <template v-else>
          <strong id="animation-delete-title">删除「{{ deletion.b.name }}」？</strong>
          <p>包含 {{ deletion.ids.size-1 }} 个子分支、{{ deletion.clips.size }} 个实例。素材和公共路径会保留。</p>
          <p v-if="deletion.dependents.length">请先解除这些节点对它的引用：{{ deletion.dependents.join('、') }}</p>
        </template>
        <div class="actions">
          <button type="button" class="btn secondary" autofocus @click="deleteDialog.close()">取消</button>
          <button type="button" class="btn danger" :disabled="!!deletion.dependents?.length" @click="confirmDelete"><SharedIcon name="trash"/>确认删除</button>
        </div>
      </dialog>
      <div class="animation-body">
        <aside data-animation-panel="assets" class="library" @dragover="acceptAsset" @drop="acceptAsset($event)&&importDrop($event.dataTransfer.getData(assetDragType))">
          <CollapsibleCard title="素材"><template #actions><button title="新建素材" aria-label="新建素材" :aria-expanded="creating" @click="creating=!creating"><SharedIcon name="plus"/></button></template>
            <small v-if="!project.assets.length" class="edit-hint">{{ choices.length ? '选一个项目并引用，再把它放到时间线上。' : '点右上角 ＋ 新建素材，再把它放到时间线上。' }}</small>
            <Transition name="ui-expand" @before-leave="el => el.setAttribute('inert', '')">
            <form v-if="creating" @submit.prevent="run(createAsset)">
              <CustomSelect v-model="createType" aria-label="素材类型"><option value="generator">Emitter</option><option value="composition">Composition</option><option value="display">DisplayEntity</option></CustomSelect>
              <input class="input" aria-label="素材名称" placeholder="类名" v-model="createName" required><button :disabled="pending">创建素材</button>
            </form>
            </Transition>
            <CustomSelect v-model="picker" aria-label="工作区素材"><option value="">选择素材</option><option v-for="f in choices" :key="f.key" :value="f.key">{{ f.name }} · {{ f.packageName||f.type }}</option></CustomSelect>
            <div class="actions"><button :disabled="!picker||pending" @click="run(()=>attach(choices.find(f=>f.key===picker)))">引用素材</button>
              <button v-if="asset&&!sources.has(asset.id)" :disabled="!picker" @click="run(()=>attach(choices.find(f=>f.key===picker),true))">重新定位</button>
              <button :disabled="!invalidAssets.length||pending||resolving" @click="requestDeleteAssets(invalidAssets)"><SharedIcon name="trash"/>清除失效素材</button></div>
            <template v-if="project.assets.length">
              <small class="edit-hint">{{ asset ? '拖到时间线安排出场，双击编辑源素材。' : '单击选中素材，或直接拖到时间线。' }}</small>
              <button v-if="asset && sources.has(asset.id)" class="edit-primary" :disabled="!!placementHint" @click="placeAtHead"><SharedIcon name="plus"/>放到播放头 · {{ tick }} t</button>
              <small v-if="asset && placementHint" class="edit-hint">{{ placementHint }}</small>
            </template>
            <button v-for="a in project.assets" :key="a.id" class="item" draggable="true" @dragstart="$event.dataTransfer.effectAllowed='copy';$event.dataTransfer.setData(assetDragType,a.ref)" :aria-pressed="assetId===a.id" @click="assetId=a.id" @dblclick="run(()=>openAsset(a))"
              @contextmenu.prevent.stop="openAssetMenu($event,a)" @keydown.delete.exact.stop.prevent="$event.key==='Delete'&&!$event.repeat&&requestDeleteAssets([a])">
              <SharedIcon class="project-icon" :name="assetIcons.get(a.id)"/>{{ a.name }}<small>{{ sources.has(a.id)?PARTICLE_PROJECT_EXTENSIONS[a.type]:'失效' }}</small></button>
          </CollapsibleCard>
          <Teleport v-if="assetMenu" :to="assetMenu.button.ownerDocument.body">
            <AnimationTimelineMenu :menu="assetMenu" @action="requestDeleteAssets([assetMenu.asset])" @close="closeAssetMenu"/>
          </Teleport>
        </aside>
        <aside data-animation-panel="instances" class="library">
          <CollapsibleCard title="实例"><template #actions><button title="添加实例" :disabled="!asset" @click="addClip"><SharedIcon name="plus"/></button></template>
            <small v-if="!project.clips.length" class="edit-hint">同一份素材可放多次，每个片段都是单独的实例。</small>
            <div class="instance-row" v-for="c in project.clips" :key="c.id" @contextmenu.prevent.stop="timeline?.instanceMenu($event,c)">
              <button class="item" :data-instance="c.id" :aria-pressed="selected===c.id" @click="selectClip(c.id)"><SharedIcon class="project-icon" :name="assetIcons.get(c.asset) || 'file-code'"/>{{ c.name }}<small>{{ c.start }} : {{ c.end }}</small></button>
              <button aria-label="删除实例" :title="`删除实例：${c.name}`" @click="deleteClip(c.id)"><SharedIcon name="trash"/></button></div>
          </CollapsibleCard>
        </aside>
        <aside data-animation-panel="paths" class="library">
          <CollapsibleCard title="路径"><template #actions><button title="新建路径" @click="addPath()"><SharedIcon name="plus"/></button></template>
            <small class="edit-hint">公共路径可重复使用。只想改一个片段？右键片段，创建临时路径。</small>
            <button class="item" v-for="p in project.paths" :key="p.id" :aria-pressed="pathId===p.id" @click="selected='';selectPath(p.id)"><SharedIcon name="waypoints"/>{{ p.name }}</button>
          </CollapsibleCard>
        </aside>
        <section class="stage" data-animation-panel="preview" tabindex="0" aria-label="动画 3D 预览" @keydown="viewportKey" @pointerdown.capture="!$event.target.closest('button,input')&&$event.currentTarget.focus({preventScroll:true})">
          <AnimationViewport :points="frame.points" :displays="frame.displays" :motion-entries="frame.motionEntries"
            :root="root" :interpolation-ms="smoothFrame?50:0" :path="vectorTrack||inside?null:path" :vector-track="vectorTrack" :point-target="pointTarget||displayTarget" :spatial-guide="spatialGuide" :tick="tick" :origin="clip?.position||vector()" :selection="selection" :camera-state="camera" @camera="camera=$event" @selection="selection=$event" @anchors="path.anchors=$event" @move-point="movePoint" @move-member="(id,p)=>space?.keyPosition(id,p)" @pick-display="pickDisplay" @select-control="pointPart=$event" @select-keyframe="selectViewportKey"/>
          <nav v-if="inside && clip" class="actions member-path" aria-label="内部编辑层级">
            <button @click="inside=false;members=[]">动画</button><SharedIcon name="chevron-right"/><button @click="members=[]">{{ clip.name }}</button>
            <template v-for="parent in space?.parents" :key="parent.id"><SharedIcon name="chevron-right"/><button @click="members=[parent.id]">{{ parent.name }}</button></template>
            <template v-if="members.length"><SharedIcon name="chevron-right"/><span>{{ members.length===1 ? space?.names.get(members[0]) : `${members.length} 个成员` }}</span></template> · 仅当前实例
          </nav>
          <output class="stage-readout" :data-rendered-tick="renderedTick" :aria-busy="renderedTick!==tick">{{ tick }} t · {{ frame.points.length }} 粒子<template v-if="vectorTrack"> · {{ vectorTrack.name }} · {{ variableAt(vectorTrack,tick) }}</template></output>
        </section>
      <section data-animation-panel="timeline" class="timeline" @keydown.esc.capture="picking && ($event.stopPropagation(),cancelPick())" @keydown.capture="(inside || picking) && ['Delete','Backspace'].includes($event.key) && !$event.target.closest('input,textarea,[contenteditable=true]') && $event.stopPropagation()">
      <div v-if="picking" class="pick-prompt edit-feedback">
        <SharedIcon name="coo-point-selection"/>
        <span role="status" :title="space?.follow?.problem">{{ space?.follow?.problem || `${tick} t · 点选高亮片段，原地跟随 · ${members.length ? members.length+' 个成员' : clip.name}` }}</span>
        <button ref="pickCancel" @click="cancelPick">取消 (Esc)</button>
      </div>
      <header v-show="!picking" class="actions">
        <button title="在播放头新增分支" @click="addBranch()"><SharedIcon name="plus"/>分支</button><button title="新增子分支" @click="addBranch(true)"><SharedIcon name="coo-branch"/>子分支</button>
        <button title="重播" aria-label="重播" @click="play(true)"><SharedIcon name="rotate-cw"/></button>
        <button title="上一 tick" aria-label="上一 tick" @click="stop();seek(tick-1)"><SharedIcon style="transform:scaleX(-1)" name="step-forward"/></button>
        <button :title="playing?'暂停':'播放'" :aria-label="playing?'暂停':'播放'" @click="play()"><SharedIcon :name="playing?'pause':'play'"/></button>
        <button title="下一 tick" aria-label="下一 tick" @click="stop();seek(tick+1)"><SharedIcon name="step-forward"/></button>
        <button title="吸附 (S)" aria-label="吸附 (S)" :aria-pressed="timeline?.snapping??true" @click="timeline?.toggleSnap()"><SharedIcon name="magnet"/></button>
        <NumericInput :model-value="tick" aria-label="播放头" integer :step="1" @update:model-value="stop();seek($event)"/>
        <span>预览至</span><NumericInput :model-value="project.previewEnd" aria-label="预览结束" integer :step="1" :min="1" @update:model-value="project.previewEnd=Math.max(1,Number($event))"/>
        <small v-if="space?.follow?.problem" role="alert" :title="space.follow.problem" class="timeline-tip">{{ space.follow.problem }}</small>
        <small v-else :key="timelineTip" :title="timelineTip" class="timeline-tip edit-feedback">{{ timelineTip }}</small>
      </header><AnimationTimeline ref="timeline" :picking="picking" @pick-target="space?.follow?.pick($event)" :entries="score.entries" :branches="project.branches" :starts="score.starts" :finishes="score.finishes" :natural-ends="score.naturalEnds" :limits="score.limits" :active-branch="branchId" :variables="shownVariables" :selected-keys="selectedKeys" :selected-variable-id="selectedVariable?.id"
        :end="end" :tick="tick" :selected="selected" :selected-clips="selectedClips" :can-paste="!!clipboard" @select="selectClip" @select-clips="selectClips" @seek="stop();seek($event)" @toggle-play="play()" @shuttle="$event?play(false,$event):stop()" @history="historyStep" @edit-time="editingTime=$event"
        @asset-drop="importDrop" @trim-branch="(id,n)=>project.branches.find(b=>b.id===id).duration=n"
        :branch-drop-base="branchDropBase" :member-tracks="memberTracks" @enter-members="enterMembers" @follow-clip="followClip"
        @reparent="reparent"
        @instance-action="instanceAction" @new-branch="insertBranch" @delete-branch="requestDeleteBranch" @color="(id,color)=>project.branches.find(b=>b.id===id).color=color"
        @trim-path="(id,a,b)=>{const c=project.clips.find(c=>c.id===id);c.pathStart=a;c.pathEnd=b}"
        @select-branch="selectBranch" @place-clips="placeClips" @clip-command="clipCommand" @add-key="addKey" @select-key="selectKey" @select-variable="selectVariable" @shift-keys="shiftKeys" @pick-keys="pickKeys" @remove-keys="removeKeys" @interpolate="interpolate"
        @trim="(key,a,b)=>{const c=project.clips.find(c=>c.id===key);c.start=a;c.end=b}"/></section>
        <aside data-animation-panel="properties">
          <CollapsibleCard v-model="projectSettings" title="项目设置">
            <label>映射<CustomSelect v-model="project.mapping"><option value="mojmap">Mojmap</option><option value="yarn">Yarn</option></CustomSelect></label>
            <small>编排展示实体时，联动素材须与动画使用相同映射。</small>
            <label>播放端<CustomSelect :model-value="project.playSide||'server'" @update:model-value="project.playSide=$event">
              <option value="server">服务端</option><option value="client">客户端</option>
            </CustomSelect></label>
          </CollapsibleCard>
          <CollapsibleCard v-if="branch && !clip" title="分支属性">
            <small class="edit-hint">分支中的片段一起排时间。{{ branch.after ? '等目标结束，再加上延迟时间。' : branch.parent ? '延迟从父分支开始时算起。' : '延迟从时间线起点算起。' }}</small>
            <label>名称<input class="input" v-model="branch.name"></label>
            <label v-if="branch.parent">父分支<CustomSelect :model-value="branch.parent" @update:model-value="reparent(branch.id,$event)"><option v-for="b in parentChoices" :value="b.id" :key="b.id">{{ b.name }}</option></CustomSelect></label>
            <label>启动条件<CustomSelect v-model="branch.after"><option value="">与父分支同时启动</option>
              <option v-if="branch.after && !project.clips.some(c=>'clip:'+c.id===branch.after) && !project.branches.some(b=>'branch:'+b.id===branch.after)" :value="branch.after">等待目标缺失</option>
              <option v-for="b in project.branches.filter(b=>b!==branch)" :value="'branch:'+b.id" :key="b.id">等待分支 · {{ b.name }}（含子分支）</option>
              <option v-for="c in project.clips.filter(c=>c.branch!==branch.id)" :value="'clip:'+c.id" :key="c.id">等待实例 · {{ c.name }} · {{ c.id.slice(0,6) }}</option></CustomSelect></label>
            <label>延迟 tick<NumericInput integer :step="1" :min="0" :model-value="branch.delay" @update:model-value="branch.delay=Number($event)"/></label>
            <label>启动判定<CustomSelect :model-value="branch.condition?.source||''" @update:model-value="branch.condition=$event?{source:$event,equals:branch.condition?.equals??true}:null">
              <option value="">始终执行</option><option v-for="v in project.variables.filter(v=>!v.owner&&v.type==='Boolean')" :key="v.id" :value="v.id">{{ v.name }}</option>
              <option v-for="c in project.clips.filter(c=>c.publicState)" :key="c.id" :value="'state:'+c.id">{{ c.name }} · {{ c.id.slice(0,6) }} · 运行中</option></CustomSelect></label>
            <label v-if="branch.condition">执行条件<CustomSelect :model-value="String(branch.condition.equals)" @update:model-value="branch.condition.equals=$event==='true'"><option value="true">为真</option><option value="false">为假</option></CustomSelect></label>
            <label>裁剪时长<NumericInput integer :min="0" :step="1" :model-value="branch.duration??''" placeholder="完整内容" @update:model-value="branch.duration=$event===''?null:Math.min(Number($event),score.naturalEnds.get(branch.id)-score.starts.get(branch.id))"/></label>
            <button v-if="branch.parent" @click="requestDeleteBranch(branch.id)"><SharedIcon name="trash"/>删除分支</button>
          </CollapsibleCard>
          <AnimationSpace v-if="selectedEntry?.asset && selectedEntry.source" ref="space" :key="selected" :entry="selectedEntry" :entries="score.entries" :tick="tick" :nodes="live?.nodes" :inside="inside" :selected="members" :picking="picking"
            @pick="togglePick" @committed="cancelPick" @enter="enterMembers" @leave="leaveMembers" @stop="stop" @seek="seekEdit" @source="run(()=>openAsset(selectedEntry.asset))"/>
          <CollapsibleCard v-if="clip" title="实例属性">
            <template #actions><button title="删除实例" @click="deleteClip(clip.id)"><SharedIcon name="trash"/></button></template>
            <label>名称<input class="input" v-model="clip.name"></label>
            <label>所属分支<CustomSelect :model-value="clip.branch" @update:model-value="moveBranch(clip.id,$event)"><option v-for="b in project.branches" :key="b.id" :value="b.id">{{ b.name }}</option></CustomSelect></label>
            <button v-if="clip.link" @click="detachClip(clip)"><SharedIcon name="coo-detach"/>解除{{ clip.link.edge==='end'?'接续':'并联' }}吸附</button>
            <button @click="addBranch(true,'clip:'+clip.id)">在此实例结束后接续</button>
            <label v-for="[key,label] in [['start','出场 tick'],['end','结束 tick']]" :key="key">{{ label }}<NumericInput integer :step="1" :min="0" :model-value="clip[key]" @update:model-value="clip[key]=Number($event)"/></label>
            <label>自动停止<input type="checkbox" v-model="clip.autoStop"></label>
            <template v-if="selectedEntry?.asset?.type==='composition' && selectedEntry.source && Number.isFinite(selectedEntry.stop) && selectedEntry.life>0">
              <label>停止后<output>{{ selectedEntry.release ? `消散窗口 ${selectedEntry.release} tick` : '立即移除（消散窗口为 0）' }}</output></label>
              <button @click="run(()=>openAsset(selectedEntry.asset))">编辑 Composition 素材</button>
            </template>
            <label>公开运行状态<input type="checkbox" v-model="clip.publicState"></label>
            <small v-if="clip.publicState" class="edit-hint">其他分支和变量现在可以判断这个实例是否正在运行。</small>
            <label v-if="!clip.autoStop">实例寿命<NumericInput integer :step="1" :min="1" placeholder="沿用素材" :model-value="clip.lifetime??''" @update:model-value="clip.lifetime=$event===''?null:Number($event)"/></label>
            <label>位置<VectorInput inline :model-value="formatGeneratorVectorValue('Vec3',clip.position)" @update:model-value="clip.position=parseGeneratorVectorLiteral($event)"/></label>
            <label>路径<CustomSelect :model-value="clip.localPath?'@local':clip.path" @update:model-value="usePath"><option value="">无</option><option value="@local">临时路径（仅本实例）</option><option v-for="p in project.paths" :key="p.id" :value="p.id">公共 · {{ p.name }}</option></CustomSelect></label>
            <button v-if="!clip.path && !clip.localPath" @click="instanceAction('local',clip.id)"><SharedIcon name="waypoints"/>{{ clip.savedLocalPath?'恢复临时路径':'创建临时路径' }}</button>
            <template v-if="clip.path||clip.localPath||clip.orbit">
              <small class="edit-hint">起止时间从实例出场算起。{{ clip.path?'改公共路径会影响所有引用它的实例。':clip.localPath?'临时路径只影响当前实例。':'' }}</small>
              <label v-for="[key,label] in [['pathStart','路径起点 tick'],['pathEnd','路径终点 tick']]" :key="key">{{ label }}<NumericInput integer :step="1" :min="0" :model-value="clip[key]" @update:model-value="clip[key]=Number($event)"/></label>
              <button v-if="clip.path" @click="usePath('@local')"><SharedIcon name="copy"/>{{ clip.savedLocalPath?'恢复临时路径':'复制为临时路径' }}</button>
            </template>
          </CollapsibleCard>
        </aside>
        <aside data-animation-panel="anchors">
          <CollapsibleCard v-if="path" title="曲线锚点">
            <small class="edit-hint">{{ inside || vectorTrack ? '先退出成员或变量编辑，再在视口调整路径。' : '拖动视口中的锚点改位置，拖动两侧的控制柄改弯曲方向。' }}</small>
            <label>路径名<input class="input" v-model="path.name"></label>
            <label>锚点<CustomSelect :model-value="selection?.index??0" @update:model-value="selection={index:Number($event),part:'position'}">
              <option v-for="(_,i) in path.anchors" :key="i" :value="i">{{ i+1 }}</option></CustomSelect></label>
            <label v-for="[key,title] in [['point','位置'],['incoming','入控制柄'],['outgoing','出控制柄']]" :key="key">{{ title }}
              <VectorInput inline :model-value="formatGeneratorVectorValue('Vec3',node[key])" @update:model-value="node[key]=parseGeneratorVectorLiteral($event)"/></label>
            <div class="actions"><button title="添加锚点" :disabled="path.anchors.length>=16" @click="path.anchors.splice((selection?.index??0)+1,0,anchor(node.point.x+1,node.point.y,node.point.z));selection={index:(selection?.index??0)+1,part:'position'}"><SharedIcon name="plus"/></button>
              <button title="删除锚点" :disabled="path.anchors.length<=2" @click="path.anchors.splice(selection?.index??0,1);selection=null"><SharedIcon name="trash"/></button></div>
          </CollapsibleCard>
          <small v-else class="edit-hint">选中带路径的片段，或在「路径」里新建公共路径。</small>
        </aside>
        <AnimationBindings :project="project" :clip="clip" :fields="sourceFields" :selected-keys="selectedKeys" :point-target="pointTarget" @new-variable="instanceAction('variable',$event)" @clear-selection="pickKeys([])" @add-key="addKey" @remove-keys="removeKeys" @edit-key="editKey" @interpolate="interpolate" @select-point="selectMovePoint" @select-variable="selectVariable"/>
        <aside data-animation-panel="state">
          <CollapsibleCard v-if="clip" title="实例状态"><output class="live-state">{{ !live?'未出场':live.active?'运行中':'已停止' }}</output>
            <template v-if="live"><output class="live-position">{{ ['x','y','z'].map(k=>live.position[k].toFixed(3)).join(', ') }}</output>
              <output>{{ live.count }} {{ live.nodes?'节点':'粒子' }}</output><output v-for="(value,name) in live.variables" :key="name">{{ name }}: {{ value }}</output></template>
          </CollapsibleCard>
          <small v-else class="edit-hint">点选时间线上的片段，查看当前时刻的位置和运行状态。</small>
        </aside>
      </div>
    </template>
  </main>
</template>
<style>
.animation-editor .member-path{position:absolute;top:6px;left:6px;max-width:calc(100% - 16px);border-radius:var(--radius3);padding:var(--space-1);background:var(--panel);overflow-wrap:anywhere}
.animation-editor{isolation:isolate;display:flex;flex-direction:column;height:var(--app-vh,100dvh);min-height:0;overflow:hidden;background:var(--bg);color:var(--text);font-size:13px;container-type:inline-size}
.animation-header,.animation-editor .actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.animation-header{min-height:42px;padding:4px 12px;background:var(--panel);border-bottom:1px solid var(--line)}
.animation-header>span:not(.shared-icon),.animation-editor small,.timeline header>span{color:var(--muted)}.animation-header small{margin-left:auto}
.animation-editor :is([data-animation-panel],.animation-header) button:not(.collapsible-card__toggle,.cp-select-trigger){display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:4px 7px;min-height:26px;font:inherit;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:var(--radius3);cursor:pointer}
.animation-editor button:disabled{opacity:.45;cursor:default}.animation-editor button[aria-pressed=true]{background:color-mix(in srgb,var(--accent) 18%,var(--panel));border-color:var(--accent)}
.animation-editor aside[data-animation-panel]{overflow:auto;padding:6px;box-sizing:border-box;min-width:0;background:var(--panel)}.animation-editor .stage{position:relative;min-width:0;min-height:0;overflow:hidden}.animation-editor .preview-host{width:100%;height:100%;min-height:0}.stage-readout{position:absolute;bottom:8px;left:8px;background:var(--panel);color:var(--muted);padding:3px 7px;pointer-events:none;border-radius:var(--radius3)}
.animation-editor .preview-canvas{display:block;width:100%;height:100%;border:0;border-radius:0;background:transparent}.animation-editor .small-panels{display:none}
.animation-editor aside[data-animation-panel] {
  --animation-gap: var(--editor-island-gap, 10px);
  --animation-columns: 6.5em minmax(0, 1fr);
  padding: var(--space-2, 8px);
  overflow-wrap: anywhere;
}
.animation-editor aside .collapsible-card + .collapsible-card { margin-block-start: var(--animation-gap); }
.animation-editor aside .collapsible-card__body-inner { container: animation-fields / inline-size; }
.animation-editor aside :is(.collapsible-card__body-inner, form, .animation-group, .animation-key-fields) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--animation-gap);
  min-width: 0;
}
.animation-editor aside :is(.animation-group + .animation-group, .animation-key-fields) {
  border-top: 1px solid var(--line);
  padding-block-start: var(--animation-gap);
}
.animation-editor aside :is(label:not(.vector-input__cell), .point-field) {
  display: grid;
  grid-template-columns: var(--animation-columns);
  align-items: center;
  gap: var(--space-1, 4px) var(--animation-gap);
  min-width: 0;
  color: var(--text-soft, var(--muted));
  line-height: 1.4;
}
.animation-editor aside :is(label, .point-field) > :is(output, .custom-select-host, .numeric-input, .vector-input, .point-value) {
  min-width: 0;
  color: var(--text);
}
.animation-editor aside :is(label, form) > input.input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: var(--editor-field-height, 34px);
  padding: 0 var(--editor-field-inset, 10px);
  color: var(--text);
  background: var(--input-bg);
  border: 1px solid var(--control-border, var(--line2));
  border-radius: var(--radius3);
}
.animation-editor aside input[type=checkbox] { justify-self: start; margin: 0; accent-color: var(--accent); }
.animation-editor aside label:has(> input[type=checkbox]) { min-height: 24px; }
.animation-editor aside .animation-group > button { justify-self: end; }
.animation-editor aside .animation-group > .actions { justify-content: space-between; }
.animation-editor aside .actions > button { max-width: 100%; white-space: normal; }
.animation-editor aside :is(small, output) { line-height: 1.5; }
.animation-editor aside output { font-variant-numeric: tabular-nums; }
.animation-editor .instance-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-1, 4px); }
.animation-editor aside[data-animation-panel] button.item { width: 100%; min-width: 0; justify-content: flex-start; text-align: left; white-space: normal; overflow-wrap: anywhere; }
.animation-editor .item small { margin-left: auto; flex-shrink: 0; }
.animation-editor .timeline .timeline-tip[role=alert] { color:var(--danger-text,var(--danger)); }
.animation-editor [data-animation-panel] :is(.bar,button.item)[data-follow-hover] {
  outline:2px solid var(--success,var(--accent));outline-offset:-2px;
  background:color-mix(in srgb,var(--success,var(--accent)) 32%,var(--panel));
}
.animation-editor .edit-hint,.animation-editor .timeline-tip { font-size:12px;line-height:1.5;overflow-wrap:anywhere; }
.animation-editor :is(aside[data-animation-panel],.timeline header) button:not(.collapsible-card__toggle,.cp-select-trigger):is(:hover:enabled,[aria-pressed=true]) { border-color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,var(--panel)); }
.animation-editor aside[data-animation-panel] button.edit-primary:not(.cp-select-trigger):enabled { border-color:color-mix(in srgb,var(--accent) 65%,var(--line));background:color-mix(in srgb,var(--accent) 16%,var(--panel));color:var(--accent-text,var(--text));font-weight:600; }
.animation-editor :is(aside,.timeline) button:focus-visible { outline:2px solid var(--accent);outline-offset:-2px; }
.animation-editor .timeline .timeline-tip { margin-inline-start:auto;flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis; }
.animation-editor .pick-prompt { display:flex;align-items:center;gap:var(--space-2);padding:var(--space-1) var(--space-2);background:color-mix(in srgb,var(--accent) 12%,var(--panel)); }
.pick-prompt>span:not(.shared-icon){overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}
.pick-prompt button {margin-inline-start:auto;flex:none}
@media(prefers-reduced-motion:no-preference){
  .animation-editor .edit-feedback {animation:animation-edit-in var(--ui-motion-enter,180ms) ease-out}
  @keyframes animation-edit-in{from{opacity:.45;transform:translateY(3px)}}
}
@container animation-fields (max-width: 390px) {
  .animation-editor aside :is(label:has(> .vector-input), .point-field:has(.vector-input)) { --animation-columns: minmax(0, 1fr); }
}
@container animation-fields (max-width: 240px) {
  .animation-editor aside :is(label:not(:has(> input[type=checkbox])), .point-field) { --animation-columns: minmax(0, 1fr); }
  .animation-editor aside label:has(> input[type=checkbox]) { --animation-columns: minmax(0, 1fr) auto; }
  .animation-editor aside .item small { flex-shrink: 1; }
}
.animation-editor .timeline{flex:none;min-height:0;display:flex;flex-direction:column;background:var(--panel)}.animation-editor .timeline header{flex-wrap:nowrap;overflow-x:auto;flex:none;white-space:nowrap;padding:4px 10px}.timeline header>*{flex-shrink:0}.timeline header .numeric-input{width:70px}
.animation-editor .issues{white-space:pre-line;overflow:auto;max-height:90px;color:var(--danger-text,var(--danger));padding:6px;background:var(--panel)}
.delete-dialog{max-width:min(400px,90vw);background:var(--panel);color:var(--text);border:1px solid var(--line2);border-radius:var(--radius3);box-shadow:var(--elev-2)}.delete-dialog::backdrop{background:var(--scrim)}
.delete-dialog .actions{justify-content:flex-end;gap:8px;margin-top:16px}
@media(forced-colors:active){.animation-editor button[aria-pressed=true]{border-color:Highlight;color:Highlight}}
@container(max-width:650px){.animation-header{min-height:32px}}
</style>
