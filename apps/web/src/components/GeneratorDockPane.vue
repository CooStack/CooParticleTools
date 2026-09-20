<template>
  <section class="dock-pane">
    <section class="dock-window surface">
      <div class="dock-toolbar">
        <header class="dock-header" :class="{ 'viewport-tool-surface': $slots.toolbar }">
          <button class="dock-grip" :aria-label="`拖动${title}`" :title="`拖动${title}`">
            <SharedIcon name="move" /><strong>{{ title }}</strong>
          </button>
          <slot name="actions" />
        </header>
        <slot name="toolbar" />
      </div>
      <div class="dock-content"><slot /></div>
    </section>
  </section>
</template>

<script setup>
import SharedIcon from './SharedIcon.vue';
defineProps({ title: String });
</script>

<style scoped>
.dock-pane { min-width: 0; min-height: 0; position: relative; }
.dock-window { display: flex; flex-direction: column; height: 100%; min-width: 0; min-height: 0; border: 1px solid var(--line); border-radius: var(--radius); background: var(--bg-panel); box-shadow: var(--shadow2); overflow: hidden; }
.dock-toolbar { flex: 0 0 auto; min-width: 0; }
.dock-header { display: flex; flex: 0 0 auto; align-items: center; gap: 8px; min-height: 42px; padding: 6px 10px; border-bottom: 1px solid var(--line); }
.dock-grip { display: inline-flex; flex: 1 1 auto; align-items: center; gap: 8px; margin-right: auto; min-width: 0; padding: 4px 0; background: transparent; border: 0; color: var(--text); cursor: grab; touch-action: none; font: inherit; }
.dock-grip .shared-icon { color: var(--text-soft); }
.dock-content { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; gap: 12px; padding: 12px; overflow: auto; scrollbar-gutter: stable; }
.dock-content > :deep(*) { flex-shrink: 0; min-width: 0; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
