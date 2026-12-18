import { parseGeneratorVectorLiteral, formatGeneratorVectorValue } from '../generator/bindings.js';

export const channels = ['x','y','z'];
export const vectorTypes = ['Vec3','RelativeLocation','Vector3f'];
export const defaultHandles = [.33, 0, .67, 1];
export const independent = v => vectorTypes.includes(v.type) && v.curveMode === 'axes';
export const spatial = v => vectorTypes.includes(v.type) && v.curveMode === 'space';
export const lanesFor = v => v.external ? [] : independent(v) ? channels : [''];
export const keysFor = (v,axis='') => axis ? v.axisKeys?.[axis] || [] : v.keys;
export const activeKeys = v => lanesFor(v).flatMap(axis => keysFor(v,axis));
const storedInitialFor = (v,axis) => axis ? parseGeneratorVectorLiteral(v.value)[axis] : v.value;
export const firstKey = (v,axis) => keysFor(v,axis).reduce((first,key)=>!first||key.tick<first.tick?key:first,null);
export const initialFor = (v,axis) => (v.external?undefined:firstKey(v,axis)?.value) ?? storedInitialFor(v,axis);
export function setVariableDefault(v,value){
  if(v.external){v.value=value;return;}
  if(independent(v)){
    const components=parseGeneratorVectorLiteral(value);
    for(const axis of channels){
      const key=firstKey(v,axis);
      if(key)key.value=components[axis];
    }
    v.value=value;
  }else{
    const key=firstKey(v);
    if(key)key.value=value;
    else v.value=value;
  }
}
export const canCurve = v => !v.external && (vectorTypes.includes(v.type) || ['Double','Float','Int'].includes(v.type)
  || (v.type === 'Long' && (v.keys.length?v.keys.map(k=>k.value):[v.value]).every(x=>Number.isSafeInteger(Number(x)))));
export function setCurveMode(v, mode) {
  // Keep both edits when switching back. Seed the independent tracks on first use.
  if(mode==='axes' && !v.axisKeys) v.axisKeys=Object.fromEntries(channels.map(axis=>[axis,
    v.keys.map(({spatialHandles,...k})=>({...k,id:crypto.randomUUID(),value:parseGeneratorVectorLiteral(k.value)[axis],
      ...(k.handles && {handles:[...k.handles]})}))]));
  v.curveMode=mode;
}
export function segments(v,axis='') {
  const keys=[...keysFor(v,axis)].sort((l,r)=>l.tick-r.tick);
  return keys.slice(1).map((b,i)=>({a:keys[i],b}));
}
const cubic=(t,p,q,a=0,b=1)=>(1-t)**3*a+3*(1-t)**2*t*p+3*(1-t)*t*t*q+t**3*b;
export function spatialControls(a,b){
  const start=parseGeneratorVectorLiteral(a.value),end=parseGeneratorVectorLiteral(b.value);
  const offset=(part,sign)=>b.spatialHandles?.[part]||Object.fromEntries(channels.map(axis=>[axis,sign*(end[axis]-start[axis])/3]));
  const add=(point,delta)=>Object.fromEntries(channels.map(axis=>[axis,point[axis]+delta[axis]]));
  return [start,add(start,offset('outgoing',1)),add(end,offset('incoming',-1)),end];
}
export function spatialSegment(v,key){
  return spatial(v)?segments(v).find(({a,b})=>b.id===key && b.tick>a.tick):null;
}
export function setSpatialControl(v,key,part,point){
  const segment=spatialSegment(v,key);
  if(!segment || !['outgoing','incoming'].includes(part))return;
  const {a,b}=segment,base=parseGeneratorVectorLiteral((part==='outgoing'?a:b).value);
  b.spatialHandles={...b.spatialHandles,[part]:Object.fromEntries(channels.map(axis=>[axis,point[axis]-base[axis]]))};
}
export function controlValues(key,a,b){
  const h=key.handles||defaultHandles;
  return key.offsets?[a+key.offsets[0],b+key.offsets[1]]:[a*(1-h[1])+b*h[1],a*(1-h[3])+b*h[3]];
}
export function progressAt(key,u,a=0,b=1) {
  if(u<=0)return a;
  if(u>=1)return b;
  if(key.interpolation==='linear')return a*(1-u)+b*u;
  if(key.interpolation!=='bezier')return a;
  const [x1,,x2]=key.handles||defaultHandles;
  const [p,q]=controlValues(key,a,b);
  let lo=0,hi=1;
  for(let i=0;i<32;i++){
    const mid=(lo+hi)/2;
    if(cubic(mid,x1,x2)<u)lo=mid;else hi=mid;
  }
  return cubic((lo+hi)/2,p,q,a,b);
}
function sample(v,axis,tick,leftLimit=false) {
  let a,b;
  for(const k of keysFor(v,axis)){
    if(leftLimit?k.tick<tick:k.tick<=tick){
      if(!a||k.tick>=a.tick)a=k;
    }else if(!b||k.tick<b.tick)b=k;
  }
  if(!a)return b?.value??storedInitialFor(v,axis);
  if(!b || tick<=a.tick || !canCurve(v) || !['bezier','linear'].includes(b.interpolation))return a.value;
  const u=(tick-a.tick)/(b.tick-a.tick);
  if(!axis && vectorTypes.includes(v.type)){
    const f=progressAt(b,u),mix=(l,r)=>l*(1-f)+r*f;
    const l=parseGeneratorVectorLiteral(a.value),r=parseGeneratorVectorLiteral(b.value);
    const controls=spatial(v)?spatialControls(a,b):null;
    return formatGeneratorVectorValue(v.type,Object.fromEntries(channels.map(c=>[c,controls?cubic(f,controls[1][c],controls[2][c],l[c],r[c]):mix(l[c],r[c])])));
  }
  const n=progressAt(b,u,Number(a.value),Number(b.value));
  return v.type==='Int'?Math.round(n):v.type==='Long'?String(Math.round(n)):n;
}
export function variableAt(v,tick,leftLimit=false) {
  if(v.external)return v.value;
  return independent(v)?formatGeneratorVectorValue(v.type,Object.fromEntries(channels.map(axis=>[axis,sample(v,axis,tick,leftLimit)]))):sample(v,'',tick,leftLimit);
}
export function vectorTrace(v){
  const idsAtTick=new Map();
  for(const key of activeKeys(v)){
    if(!idsAtTick.has(key.tick))idsAtTick.set(key.tick,[]);
    idsAtTick.get(key.tick).push(key.id);
  }
  const ticks=[...idsAtTick.keys()].sort((a,b)=>a-b);
  if(!ticks.length)ticks.push(0);
  const at=(t,left)=>parseGeneratorVectorLiteral(variableAt(v,t,left));
  const markers=ticks.map(t=>at(t)),markerKeys=ticks.map(t=>idsAtTick.get(t)||[]),lines=[];
  for(let i=1;i<ticks.length;i++){
    const a=ticks[i-1],b=ticks[i],steps=spatial(v)?32:Math.min(32,b-a);
    let from=markers[i-1];
    for(let j=1;j<=steps;j++){
      // A held channel jumps at b; don't draw that jump as motion.
      const to=at(a+(b-a)*j/steps,j===steps);
      if(from.x!==to.x||from.y!==to.y||from.z!==to.z)lines.push(from,to);
      from=to;
    }
  }
  return {markers,markerKeys,lines};
}
