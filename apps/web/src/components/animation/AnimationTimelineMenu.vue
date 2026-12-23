<script setup>
import { nextTick,onMounted,ref } from 'vue';
import SharedIcon from '../SharedIcon.vue';
import { interpolationModes } from '../display/icons';
import { branchColors } from '../../modules/animation/branch-colors.js';
const props=defineProps({menu:Object});
const emit=defineEmits(['action','close']);
const panel=ref(null),palette=ref(false),position=ref({left:'0px',top:'0px'});
const colors=ref(null),swatches=ref(null),subPosition=ref({});
async function place(){
  await nextTick();
  const n=panel.value;if(!n)return;
  const {ownerDocument:doc}=n;
  position.value={left:`${Math.max(3,Math.min(props.menu.x,doc.documentElement.clientWidth-n.offsetWidth-4))}px`,
    top:`${Math.max(3,Math.min(props.menu.y,doc.documentElement.clientHeight-n.offsetHeight-4))}px`};
  n.querySelector('button:not(:disabled)')?.focus();
}
async function sub(value,focus=false){
  palette.value=value;await nextTick();
  if(!value){if(focus)colors.value?.focus();return;}
  const n=swatches.value;if(!n)return;
  const doc=n.ownerDocument.documentElement,r=panel.value.getBoundingClientRect(),trigger=colors.value.getBoundingClientRect();
  const left=r.right+n.offsetWidth<doc.clientWidth?r.right-1:Math.max(3,r.left-n.offsetWidth+1);
  subPosition.value={left:`${left}px`,top:`${Math.max(3,Math.min(trigger.top,doc.clientHeight-n.offsetHeight-4))}px`};
  if(focus)n.querySelector('[aria-checked=true]')?.focus();
}
function key(e){
  if(e.key==='Tab'){emit('close');return;}
  if(e.key==='Escape'){palette.value?sub(false,true):emit('close');return;}
  if(e.key==='ArrowLeft'&&palette.value){sub(false,true);return;}
  if(e.key==='ArrowRight'&&e.target.dataset.colors){sub(true,true);return;}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  const buttons=[...e.currentTarget.querySelectorAll('button:not(:disabled)')];
  buttons[(buttons.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();
  e.preventDefault();
}
onMounted(place);
</script>
<template>
  <div class="menu-shield" @pointerdown.self.prevent="emit('close')" @contextmenu.self.prevent="emit('close')">
    <div ref="panel" role="menu" :aria-label="menu.member?'成员操作':menu.asset?'素材操作':menu.clip?'实例操作':menu.keyMenu?'关键帧操作':'分支操作'" class="timeline-menu" :style="position" @keydown.stop="key" @contextmenu.prevent
      @pointerover="($event.target.closest('button')&&!$event.target.closest('[data-colors]'))&&sub(false)">
      <template v-if="menu.member">
        <button role="menuitem" :disabled="menu.disabled" @click="emit('action','detach')"><SharedIcon name="coo-detach"/>从此时脱离</button>
      </template>
      <template v-else-if="menu.asset">
        <button role="menuitem" @click="emit('action','delete')"><SharedIcon name="trash"/>删除素材引用</button>
      </template>
      <template v-else-if="menu.clip">
        <small>{{ menu.ids.length>1?`已选 ${menu.ids.length} 个实例`:menu.clip.name }}</small>
        <button role="menuitem" @click="emit('action','cut')"><SharedIcon name="coo-cut"/>剪切</button>
        <button role="menuitem" @click="emit('action','copy')"><SharedIcon name="copy"/>复制</button>
        <button role="menuitem" :disabled="!menu.canPaste" @click="emit('action','paste')"><SharedIcon name="coo-paste"/>粘贴到播放头</button>
        <template v-if="menu.ids.length===1">
          <button role="menuitem" @click="emit('action','local')"><SharedIcon name="waypoints"/>{{ menu.clip.localPath?'编辑临时路径':'创建临时路径' }}</button>
          <button role="menuitem" @click="emit('action','public')"><SharedIcon name="plus"/>创建公共路径</button>
          <button role="menuitem" @click="emit('action','variable')"><SharedIcon name="coo-variable"/>创建变量</button>
          <button role="menuitem" @click="emit('action','bindings')"><SharedIcon name="settings-2"/>编辑实例变量</button>
        </template>
        <button role="menuitem" @click="emit('action','delete')"><SharedIcon name="trash"/>{{ menu.ids.length>1?'删除所选实例':'删除实例' }}</button>
      </template>
      <template v-else-if="menu.keyMenu">
        <button role="menuitem" @click="emit('action','add-key')"><SharedIcon name="coo-keyframe-add"/>在此添加关键帧</button>
        <template v-if="menu.hasSelection">
          <template v-if="menu.curves">
            <button v-for="(item,mode) in interpolationModes" :key="mode" role="menuitem" @click="emit('action','interpolate',mode)">
              <SharedIcon :name="item.icon"/>{{ item.label }}
            </button>
          </template>
          <button role="menuitem" @click="emit('action','delete-keys')"><SharedIcon name="coo-keyframe-remove"/>删除选中关键帧</button>
        </template>
      </template>
      <template v-else>
        <small>{{ menu.branch.name }} · {{ menu.tick }} t</small>
        <button role="menuitem" :disabled="!menu.canPaste" @click="emit('action','paste')"><SharedIcon name="coo-paste"/>粘贴到此处</button>
        <button role="menuitem" @click="emit('action','child')"><SharedIcon name="coo-branch"/>新建子分支</button>
        <template v-if="menu.branch.parent">
          <button role="menuitem" @click="emit('action','sibling')"><SharedIcon name="plus"/>新建同级分支</button>
          <button ref="colors" role="menuitem" aria-haspopup="menu" :aria-expanded="palette" data-colors="true" @pointerenter="sub(true)" @click="sub(true,true)"><i :style="{background:menu.color}"></i>颜色<SharedIcon name="chevron-right" class="chosen"/></button>
          <button role="menuitem" @click="emit('action','delete-branch')"><SharedIcon name="trash"/>删除分支</button>
        </template>
      </template>
    </div>
    <div v-if="palette" ref="swatches" role="menu" aria-label="颜色" class="timeline-menu" :style="subPosition" @keydown.stop="key" @contextmenu.prevent>
      <button v-for="[name,hex] in branchColors" :key="hex" role="menuitemradio" :aria-checked="menu.color===hex" @click="emit('action','color',hex)">
        <i :style="{background:hex}"></i>{{ name }}<SharedIcon v-if="menu.color===hex" name="coo-check" class="chosen"/>
      </button>
    </div>
  </div>
</template>
<style scoped>
.menu-shield { position: fixed; inset: 0; z-index: 1100; }
.timeline-menu {
  position: fixed; box-sizing: border-box; min-width: min(170px, 97vw);
  max-height: calc(100vh - 8px); overflow: auto; display: grid; gap: 1px; padding: 4px;
  border: 1px solid var(--line2); border-radius: var(--radius3); color: var(--text);
  background: var(--glass-base, var(--panel)); box-shadow: var(--elev-2);
}
.timeline-menu button {
  display: flex; align-items: center; gap: 8px; padding: 4px 8px; min-height: 26px;
  text-align: left; background: transparent; color: inherit; font: inherit; border: 0;
  border-radius: var(--radius3); cursor: pointer;
}
.timeline-menu button:disabled { opacity: .45; cursor: default; }
.timeline-menu button:not(:disabled):is(:hover, :focus-visible) {
  background: var(--hover-veil, var(--panel2)); outline: 2px solid var(--focus-color, var(--accent)); outline-offset: -2px;
}
.timeline-menu i { width: 14px; height: 14px; border-radius: var(--radius3); }
.timeline-menu small { padding: 4px 8px; color: var(--muted); }
.chosen { margin-inline-start: auto; color: var(--accent-text, var(--text)); }
</style>
