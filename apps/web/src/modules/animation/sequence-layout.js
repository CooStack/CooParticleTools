// Pack siblings into time lanes first. Each lane then reserves the height of
// its tallest expanded child, so expanding a sequence never covers a sibling.
export function sequenceLayout({branches,entries,starts,finishes,limits,end},opened) {
  const roots=branches.filter(b=>!b.parent);
  const main=roots.length===1?roots[0]:null;
  const elements=[],visited=new Set();
  function layout(owner,start,stop,depth) {
    const items=[];
    for(const e of entries)if(e.clip.branch===owner?.id && e.start<stop && e.end>start){
      items.push({e,start:e.start,stop:Math.min(stop,e.end),height:1,owner:owner.id,origin:start});
    }
    const children=owner?branches.filter(b=>b.parent===owner.id):roots;
    for(const b of children){
      const a=starts.get(b.id),z=Math.min(stop,finishes.get(b.id),limits.get(b.id));
      if(visited.has(b.id)||!Number.isFinite(a)||a>=stop||z<a)continue;
      visited.add(b.id);
      const body=opened.has(b.id)?layout(b,a,z,depth+1):null;
      items.push({branch:b,start:a,stop:z,height:1+(body?.height||0),body,depth});
    }
    items.sort((a,b)=>a.start-b.start);
    const bands=[];
    for(const item of items){
      let band=bands.find(l=>l.stop<=item.start);
      if(!band){band={stop:0,height:1,items:[]};bands.push(band);}
      band.stop=item.stop;band.height=Math.max(band.height,item.height);band.items.push(item);
    }
    let top=0;
    for(const band of bands){
      for(const item of band.items)item.row=top;
      top+=band.height;
    }
    return {items,height:Math.max(1,top)};
  }
  function flatten(tree,top){
    for(const item of tree.items){
      const row=top+item.row;
      elements.push({...item,row});
      if(item.body)flatten(item.body,row+1);
    }
  }
  const tree=layout(main,main?(starts.get(main.id)??0):0,Math.min(end,limits.get(main?.id)??Infinity),0);
  flatten(tree,0);
  return {main,elements,height:tree.height};
}
