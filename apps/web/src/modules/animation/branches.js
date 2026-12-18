export const newBranch = (name, parent = '', after = '') => ({
  id: crypto.randomUUID(), name, parent, after, delay: 0
});

function singleRoot(project) {
  const {branches,clips}=project,roots=branches.filter(b=>!b.parent);
  if(roots.length<2)return project;
  const main=roots.find(b=>b.id==='stage-0')||roots.find(b=>b.name==='主分支');
  // Extending a branch that someone waits for would move its barrier or create
  // a cycle. Keep that branch intact under a neutral timeline in that case.
  const adopt=main && main.delay===0 && !main.after && !main.condition && main.duration==null &&
    !branches.some(b=>b.after===`branch:${main.id}`);
  let root=main;
  if(!adopt){
    let id='timeline-root';
    while(branches.some(b=>b.id===id))id+='-';
    root={id,name:main?'主时间线':'主分支',parent:'',after:'',delay:0};
  }
  const nested=branches.map(b=>{
    if(b===root||b.parent)return b;
    const empty=!clips.some(c=>c.branch===b.id)&&!branches.some(child=>child.parent===b.id);
    return {...b,parent:root.id,...(empty?{emptyTicks:0}:{})};
  });
  return {...project,branches:adopt?nested:[root,...nested]};
}

// Old stages were barriers: all clips in a stage finished before the next one began.
export function withBranches(project) {
  if (project.branches?.length) return singleRoot(project);
  const stages = [...new Set(project.clips.map(c => c.stage ?? 0))].sort((a,b) => a-b);
  if (!stages.length) stages.push(0);
  const branches = stages.map((s,i) => ({
    id:`stage-${s}`, name:stages.length===1 ? '主分支' : `阶段 ${s}`, parent:'',
    after:i ? `branch:stage-${stages[i-1]}` : '', delay:0
  }));
  return singleRoot({...project, branches, clips:project.clips.map(c => ({...c,branch:`stage-${c.stage ?? 0}`}))});
}

export function scheduleBranches(project, lifetime) {
  const branches = new Map(project.branches.map(b => [b.id,b]));
  const clips = new Map(project.clips.map(c => [c.id,c]));
  const starts = new Map(), finishes = new Map(), naturalEnds=new Map(), limits=new Map(), clipStarts = new Map(), visiting = new Set(), errors = new Set();
  function limit(b) {
    if(!b)return Infinity;
    if(limits.has(b.id))return limits.get(b.id);
    limits.set(b.id,Infinity);
    if(b.duration!=null && (!Number.isSafeInteger(b.duration)||b.duration<0))errors.add(`${b.name}：裁剪时长无效`);
    const t=Math.min(b.duration==null?Infinity:resolve(b)+b.duration,limit(branches.get(b.parent)));
    limits.set(b.id,t);return t;
  }
  function clipStart(c) {
    if (clipStarts.has(c.id)) return clipStarts.get(c.id);
    const token=`clip:${c.id}`;
    if (visiting.has(token)) { errors.add(`${c.name}：实例存在循环依赖`);return Infinity; }
    visiting.add(token);
    let base=branches.has(c.branch)?resolve(branches.get(c.branch)):Infinity;
    if(c.link) {
      const source=clips.get(c.link.clip);
      if(!source || !['start','end'].includes(c.link.edge)) {
        errors.add(`${c.name}：吸附目标缺失或无效`);base=Infinity;
      } else base=Math.max(base,Math.min(clipStart(source)+(c.link.edge==='end'?lifetime(source):0),limit(branches.get(source.branch))));
    }
    const t=base+c.start;visiting.delete(token);clipStarts.set(c.id,t);
    return t;
  }
  function resolve(b, finish = false) {
    const memo = finish ? finishes : starts;
    if (memo.has(b.id)) return memo.get(b.id);
    const token = `${finish?'end':'start'}:${b.id}`;
    if (visiting.has(token)) { errors.add(`${b.name}：分支存在循环依赖`); return Infinity; }
    visiting.add(token);
    let time;
    if (finish) {
      time = resolve(b);
      let empty=true;
      for (const c of clips.values()) if (c.branch===b.id) {empty=false;time=Math.max(time,clipStart(c)+lifetime(c));}
      for (const child of branches.values()) if (child.parent===b.id) {empty=false;time=Math.max(time,resolve(child,true));}
      if(empty && b.parent && b.emptyTicks!==0)time+=20;
      naturalEnds.set(b.id,time);
      if(b.duration!=null)time=Math.min(time,resolve(b)+b.duration);
    } else {
      time = b.parent ? branches.has(b.parent) ? resolve(branches.get(b.parent)) : Infinity : 0;
      if (b.parent && !branches.has(b.parent)) errors.add(`${b.name}：父分支缺失`);
      if (b.after) {
        const [kind,id] = b.after.split(':');
        const c = clips.get(id);
        let wait = Infinity;
        if (kind==='branch' && branches.has(id)) wait=Math.min(resolve(branches.get(id),true),limit(branches.get(id)));
        else if (kind==='clip' && c && branches.has(c.branch)) wait=Math.min(clipStart(c)+lifetime(c),limit(branches.get(c.branch)));
        else errors.add(`${b.name}：等待目标缺失，请重新选择`);
        if (!Number.isFinite(wait)) errors.add(`${b.name}：等待目标没有可确定的结束时间`);
        time=Math.max(time,wait);
      }
      if (!Number.isSafeInteger(b.delay) || b.delay<0) errors.add(`${b.name}：延迟 tick 无效`);
      time+=b.delay;
    }
    visiting.delete(token);
    memo.set(b.id,time);
    return time;
  }
  for (const b of branches.values()) resolve(b,true);
  for (const b of branches.values())limit(b);
  return { starts, finishes, naturalEnds, limits, clipStarts, errors:[...errors] };
}
