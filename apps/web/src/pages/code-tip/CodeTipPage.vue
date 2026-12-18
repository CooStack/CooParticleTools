<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import EditorPanel from '../../components/code-tip/EditorPanel.vue';
import PreviewPanel from '../../components/code-tip/PreviewPanel.vue';
import TypeLibraryPanel from '../../components/code-tip/TypeLibraryPanel.vue';
import TypeMappingPanel from '../../components/code-tip/TypeMappingPanel.vue';
import { useCodeTip } from '../../modules/code-tip/useCodeTip';
import type { MonacoApi } from '../../modules/code-tip/core-types';
import type { TypeLibraryPanelApi } from '../../modules/code-tip/library-types';
import type { TypeMappingPanelApi } from '../../modules/code-tip/mapping-types';

const initialCode = `type DemoReport = {
  target: string;
  score: number;
  stamp: string;
};

async function runDemo() {
  const score = await magicBolt("aurora-core", { retries: 2 });
  const report: DemoReport = {
    target: "aurora-core",
    score,
    stamp: toolkit.nowISO()
  };

  console.log("report", report);
  console.log("sum", toolkit.sum(report.score, 12));
}

runDemo();`;
const initialMappings = [
  { id: 'default-vec3', type: 'alias', ts: 'Vec3', kotlin: 'net.minecraft.util.math.Vec3d', description: 'MC-like 三维向量', enabled: true },
  { id: 'default-list', type: 'template', ts: 'List<${T}>', kotlin: 'kotlin.collections.List<${T}>', description: 'Kotlin List 对应 TS 数组语义', enabled: true },
  { id: 'default-record', type: 'template', ts: 'Record<${K}, ${V}>', kotlin: 'kotlin.collections.Map<${K}, ${V}>', description: 'Kotlin Map 映射到 TS Record', enabled: true }
];
const editorPanel = ref<InstanceType<typeof EditorPanel> | null>(null);
const previewPanel = ref<InstanceType<typeof PreviewPanel> | null>(null);
const typeLibraryPanel = ref<TypeLibraryPanelApi | null>(null);
const typeMappingPanel = ref<TypeMappingPanelApi | null>(null);
const editor = useCodeTip({
  editorHost: () => editorPanel.value?.host || null,
  previewHost: () => previewPanel.value?.host || null,
  language: 'typescript', initialCode, libs: []
});
const { status, runtimeStatus, problems, consoleRows, active } = editor;
type DemoApi = {
  editorApi: NonNullable<typeof editor.api.value>;
  typeLibraryPanel: TypeLibraryPanelApi;
  typeMappingPanel: TypeMappingPanelApi;
};
const host = window as Window & { codeTipDemo?: DemoApi };
let demo: DemoApi | undefined;
let disposed = false;
let themeObserver: MutationObserver | undefined;

function syncMonacoTheme(monaco: MonacoApi) {
  // The adapter's public Monaco subset does not include the standalone theme API.
  const themeApi = monaco.editor as MonacoApi['editor'] & { setTheme?: (name: string) => void };
  const dark = document.body.dataset.theme?.endsWith('-dark');
  themeApi.setTheme?.(dark ? 'vs-dark' : 'vs');
}

const ready = editor.ready.then(() => {
  const editorApi = editor.api.value;
  if (disposed || !editorApi || !typeLibraryPanel.value || !typeMappingPanel.value) return;
  syncMonacoTheme(editorApi.monaco);
  themeObserver = new MutationObserver(() => syncMonacoTheme(editorApi.monaco));
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
  editorApi.registerCompletionProvider({
    provideCompletionItems() {
      return [{
        label: '向量示例', kind: 'snippet', detail: '插入 Vec3 示例对象',
        documentation: '用于快速验证映射类型提示',
        insertText: 'const vec: Vec3 = { x: 0, y: 0, z: 0 };', snippet: false
      }];
    }
  });
  demo = { editorApi, typeLibraryPanel: typeLibraryPanel.value, typeMappingPanel: typeMappingPanel.value };
  host.codeTipDemo = demo;
});
onBeforeUnmount(() => {
  disposed = true;
  themeObserver?.disconnect();
  if (host.codeTipDemo === demo) delete host.codeTipDemo;
});
defineExpose({ ready });
</script>

<template>
<header class="ct-demo-header">
    <h1 class="ct-demo-title">CodeTip 编辑器演示</h1>
    <p class="ct-demo-subtitle">
      纯静态 HTML/CSS/JS：Monaco + TS Worker，支持中文面板、问题列表、类型库与 TS↔Kotlin 映射。
    </p>
  </header>

  <main class="ct-demo-layout">
    <section class="ct-main-column">
      <section id="editor">
        <EditorPanel v-if="active" ref="editorPanel" :language="editor.language" :status="status" :problems="problems"
          @run="editor.run" @clear-problems="editor.clearProblems"/>
      </section>
    </section>

    <section class="ct-side-column">
      <section id="preview">
        <PreviewPanel v-if="active" ref="previewPanel" :status="runtimeStatus" :rows="consoleRows"
          @clear-console="editor.clearConsole"/>
      </section>
      <section class="ct-side-panels-grid">
        <section id="type-library">
          <TypeLibraryPanel ref="typeLibraryPanel" @change="editor.setTypeLibraries"/>
        </section>
        <section id="type-mapping">
          <TypeMappingPanel ref="typeMappingPanel" :initial-mappings="initialMappings"
            @change="editor.setMappingDts($event.dts, '__mapping__.d.ts')"/>
        </section>
      </section>
    </section>
  </main>
</template>
