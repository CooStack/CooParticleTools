import { newClip } from './score.js';
import { newBranch } from './branches.js';

export const assetDragType='application/x-coo-animation-asset';
export function acceptAsset(e) {
  if(!e.dataTransfer?.types.includes(assetDragType))return false;
  e.preventDefault();e.dataTransfer.dropEffect='copy';return true;
}
export function snapSide(rect,x,y) {
  const dx=(x-rect.left)/rect.width, dy=(y-rect.top)/rect.height;
  if(Math.min(dy,1-dy)<.27 && Math.min(dx,1-dx)>Math.min(dy,1-dy))
    return dy<.5?'above':'below';
  return dx<.5?'before':'after';
}
export function placeAsset(project,asset,drop,starts) {
  const b=project.branches.find(b=>b.id===drop.branch);
  if(!b)throw new Error('放置目标分支不存在');
  const c=newClip(asset), duration=c.end-c.start;
  c.branch=b.id;
  const target=project.clips.find(c=>c.id===drop.clip);
  if(drop.mode==='branch-end') {
    const next=newBranch(`${asset.name} 接续`,b.parent,`branch:${b.id}`);
    for(const branch of project.branches)if(branch.after===`branch:${b.id}`)branch.after=`branch:${next.id}`;
    project.branches.push(next);c.branch=next.id;
  } else if(drop.mode==='at') {
    if(!Number.isFinite(starts.get(b.id)))throw new Error('该分支尚无有效的启动时间');
    if(drop.tick<starts.get(b.id))throw new Error('不能放到分支起点之前');
    c.start=drop.tick-starts.get(b.id);c.end=c.start+duration;
  } else {
    if(!target || target.branch!==b.id)throw new Error('放置目标实例已改变');
    if(drop.mode==='before') {
      c.link=target.link;c.start=target.start;c.end=c.start+duration;
      target.end-=target.start;target.start=0;target.link={clip:c.id,edge:'end'};
    } else {
      if(drop.mode==='after') {
        for(const next of project.clips)if(next.link?.clip===target.id && next.link.edge==='end')next.link={clip:c.id,edge:'end'};
        for(const branch of project.branches)if(branch.after===`clip:${target.id}`)branch.after=`clip:${c.id}`;
      }
      c.link={clip:target.id,edge:drop.mode==='after'?'end':'start'};
    }
  }
  project.clips.splice(target ? project.clips.indexOf(target)+(['before','above'].includes(drop.mode)?0:1) : project.clips.length,0,c);
  return c;
}
