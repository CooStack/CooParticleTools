<script setup lang="ts">
import { onBeforeUnmount, onMounted, type Component } from 'vue';

const props = defineProps<{
  component: Component;
  runtime?: () => Promise<unknown>;
  componentProps?: Record<string, unknown>;
  styles: string[];
  scripts?: string[];
}>();

const styleLinks: HTMLLinkElement[] = [];
const scriptElements: HTMLScriptElement[] = [];

function assetUrl(path: string): string {
  return /^https?:\/\//.test(path) ? path : `${import.meta.env.BASE_URL}${path}`;
}

function loadStyles(): void {
  for (const path of props.styles) {
    const href = assetUrl(path);
    if (document.head.querySelector(`link[data-direct-editor-style="${href}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.directEditorStyle = href;
    document.head.appendChild(link);
    styleLinks.push(link);
  }
}

async function loadScripts(): Promise<void> {
  for (const path of props.scripts || []) {
    const src = assetUrl(path);
    if (document.head.querySelector(`script[data-direct-editor-script="${src}"]`)) continue;
    const script = document.createElement('script');
    script.src = src;
    script.dataset.directEditorScript = src;
    document.head.appendChild(script);
    scriptElements.push(script);
    await new Promise<void>((resolve, reject) => {
      script.addEventListener('load', () => resolve(), { once: true });
      script.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
    });
  }
}

onMounted(async () => {
  loadStyles();
  await loadScripts();
  await props.runtime?.();
});

onBeforeUnmount(() => {
  for (const link of styleLinks) link.remove();
  for (const script of scriptElements) script.remove();
});
</script>

<template>
  <component :is="props.component" v-bind="props.componentProps || {}" />
</template>
