<script setup lang="ts">
import { nextTick, ref, shallowRef } from 'vue';
import CustomSelect from '../CustomSelect.vue';
import { indexItemFiles, prepareExternalItem } from '../../modules/minecraft/import-item';
import { createMinecraftObject } from '../../modules/minecraft/renderer';
import { minecraftResourceDragType } from '../../modules/minecraft/resources';
import type { ExternalItem } from '../../modules/minecraft/external-item';

const props = defineProps<{ root: string; items?: Record<string, ExternalItem>; replacing: boolean; disabled: boolean }>();
const emit = defineEmits<{ imported: [id: string, item: ExternalItem]; use: [id: string] }>();
const files = ref<HTMLInputElement>();
const folder = ref<HTMLInputElement>();
const section = ref<HTMLElement>();
const importButton = ref<HTMLButtonElement>();
const pack = shallowRef<Awaited<ReturnType<typeof indexItemFiles>>>();
const selected = ref('');
const busy = ref(false);
const problem = ref('');
const importedId = ref('');

async function choose(input: FileList | null) {
  if (!input?.length || busy.value) return;
  const selection = Array.from(input);
  busy.value = true;
  problem.value = importedId.value = selected.value = '';
  pack.value = undefined;
  try {
    pack.value = await indexItemFiles(selection);
    selected.value = pack.value.choices[0];
  } catch (error) {
    problem.value = `无法读取 ${selection[0].name}：${error instanceof Error ? error.message : error}`;
  } finally {
    busy.value = false;
    await nextTick();
    importButton.value?.focus();
  }
}

async function importItem() {
  if (!pack.value || busy.value) return;
  busy.value = true;
  problem.value = importedId.value = '';
  try {
    const { id, item } = await prepareExternalItem(props.root, pack.value.entries, selected.value);
    const model = await createMinecraftObject(props.root, { kind: 'item', id, externalItem: item });
    model.dispose();
    emit('imported', id, item);
    importedId.value = id;
    if (pack.value.choices.length === 1) pack.value = undefined;
  } catch (error) {
    problem.value = `无法导入 ${selected.value}：${error instanceof Error ? error.message : error}`;
  } finally {
    busy.value = false;
    await nextTick();
    if (problem.value) importButton.value?.focus();
    else section.value?.querySelector<HTMLButtonElement>('.external-row:last-child')?.focus();
  }
}

function drag(event: DragEvent, id: string) {
  event.dataTransfer?.setData(minecraftResourceDragType, JSON.stringify({ kind: 'item', id }));
}
</script>

<template>
  <section ref="section" class="external-items" aria-label="外部物品" :aria-busy="busy" @dragover.prevent @drop.prevent="choose($event.dataTransfer?.files ?? null)">
    <strong>外部物品</strong>
    <div class="row">
      <button type="button" :disabled="busy" @click="files?.click()">选择纹理或模型</button>
      <button type="button" :disabled="busy" @click="folder?.click()">资源包目录</button>
      <input ref="files" hidden type="file" multiple accept=".png,.json,.mcmeta,.zip,.jar" @change="choose(files!.files); files!.value = ''" />
      <input ref="folder" hidden type="file" webkitdirectory multiple @change="choose(folder!.files); folder!.value = ''" />
    </div>
    <small>选择 PNG、Java 版模型 JSON 和配套纹理，或拖入 ZIP / JAR。导出后需在 Kotlin 中替换纸占位物品。</small>
    <template v-if="pack">
      <CustomSelect v-if="pack.choices.length > 1" v-model="selected" aria-label="导入入口" :disabled="busy" @change="problem = importedId = ''">
        <option v-for="path in pack.choices" :key="path" :value="path">{{ path }}</option>
      </CustomSelect>
      <small>{{ selected }}</small>
      <div class="row">
        <button ref="importButton" type="button" :disabled="busy" @click="importItem">导入到工程</button>
        <button type="button" :disabled="busy" @click="pack = undefined; problem = importedId = ''">关闭文件</button>
      </div>
    </template>
    <small v-if="busy" role="status">正在读取并检查资源…</small>
    <small v-else-if="problem" role="alert">{{ problem }}</small>
    <small v-else-if="items?.[importedId]" role="status">已导入，点击下方物品使用，或拖入视口。</small>
    <button v-for="(item, id) in items" :key="id" type="button" class="external-row" :title="`${item.name} · ${id}`"
      draggable="true" :disabled="disabled" @click="emit('use', String(id))" @dragstart="drag($event, String(id))">
      <span>{{ item.name }}</span><span>{{ replacing ? '替换' : '添加' }}</span>
    </button>
  </section>
</template>

<style scoped>
.external-items { display:grid; grid-template-columns:minmax(0, 1fr); gap:8px; border-bottom:1px solid var(--line); padding-bottom:8px; }
.external-items [role=alert] { color:var(--danger-text); }
.external-row { display:flex; align-items:center; gap:8px; justify-content:space-between; }
.external-row span:first-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; direction:rtl; text-align:left; }
.external-row span:last-child { flex:none; }
</style>
