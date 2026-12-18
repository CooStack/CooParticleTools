import { DockingWorkspace } from '../workspace/docking-workspace.ts';

const panels = Object.entries({
  assets:'素材', instances:'实例', paths:'路径', preview:'3D 视口', timeline:'时间线',
  properties:'节点属性', anchors:'曲线锚点', variables:'动画变量', bindings:'实例变量', state:'实例状态',
}).map(([id,title])=>({id,title,selector:`[data-animation-panel="${id}"]`}));

export function mountAnimationWorkspace(root, compact) {
  return new DockingWorkspace({
    root, editor:compact?'animation-compact':'animation', panels, source:root.querySelector('.animation-body'),
    defaultLayout(api,host) {
      function add(id, referencePanel, direction, extra={}) {
        api.addPanel({id,component:id,title:panels.find(p=>p.id===id).title,
          ...(referencePanel && {position:{referencePanel,direction}}),...extra});
      }
      const timelineHeight=Math.min(250,Math.round(host.clientHeight*.29));
      const configHeight=Math.min(230,Math.round(host.clientHeight*.26));
      add('preview');
      add('timeline','preview','below');
      add('properties',compact?'timeline':'preview',compact?'below':'right');
      add('assets',compact?'properties':'preview',compact?'within':'left');
      for(const id of ['instances','paths'])add(id,'assets','within',{inactive:true});
      for(const id of ['anchors','variables','bindings','state'])add(id,'properties','within',{inactive:true});
      if(!compact)api.getPanel('assets').api.setSize({width:Math.min(285,Math.round(host.clientWidth*.23))});
      api.getPanel('properties').api.setSize(compact?{height:configHeight}:{width:Math.min(380,Math.round(host.clientWidth*.28))});
      api.getPanel('timeline').api.setSize({height:timelineHeight});
      api.getPanel('preview').api.setActive();
    },
  });
}

export function dockTimelineBelow(workspace) {
  const panel=workspace?.api.getPanel('timeline');
  if(!panel)return;
  const height=panel.group.element.clientHeight;
  const group=workspace.api.addGroup({direction:'below'});
  panel.api.moveTo({group});
  panel.api.setSize({height:Math.min(workspace.host.clientHeight*.5,Math.max(150,height))});
  panel.api.setActive();
}
