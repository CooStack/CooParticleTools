<template>
  <Transition name="ui-overlay" @before-leave="el => el.inert = true">
  <div v-if="open" class="app-preferences-backdrop" @click.self="$emit('close')">
    <section ref="dialogRef" class="panel app-preferences-modal" role="dialog" aria-modal="true" aria-labelledby="app-preferences-title" tabindex="-1">
      <header class="panel-head">
        <div>
          <h2 id="app-preferences-title">首选项</h2>
        </div>
        <button class="btn secondary" type="button" @click="$emit('close')"><SharedIcon name="x" />关闭</button>
      </header>

      <div class="app-preferences-body">
        <AppearancePreferences />
        <section class="app-preferences-section">
        <h3>自动备份</h3>
        <label class="app-preferences-toggle">
          <input :checked="currentBackupEnabled" type="checkbox" @change="$emit('update-current-backup', $event.target.checked)" />
          <span>启用当前备份</span>
        </label>
        <div class="app-preferences-subtitle">固定备份槽</div>
        <div class="app-preferences-intervals">
          <div v-for="(minutes, index) in autoSaveIntervals" :key="'auto-save-' + index" class="app-preferences-interval-row">
            <NumericInput
              :model-value="minutes"
              :min="0.001"
              :max="10080"
              :step="0.001"
              :aria-label="'固定备份时间槽 ' + (index + 1) + '（分钟）'"
              @update:model-value="$emit('update-auto-save-interval', index, $event)"
              @commit="$emit('normalize-auto-save-intervals')"
            />
            <span>分钟</span>
            <button class="btn secondary small" type="button" :disabled="autoSaveIntervals.length <= 1" @click="$emit('remove-auto-save-interval', index)"><SharedIcon name="trash" />删除</button>
          </div>
        </div>
        <button class="btn secondary small" type="button" :disabled="autoSaveIntervals.length >= 32" @click="$emit('add-auto-save-interval')"><SharedIcon name="plus" />添加时间槽</button>
      </section>
      </div>
    </section>
  </div>
  </Transition>
</template>

<script setup>
import NumericInput from './NumericInput.vue';
import SharedIcon from './SharedIcon.vue';
import AppearancePreferences from './AppearancePreferences.vue';
import { ref, toRef } from 'vue';
import { useModalFocus } from '../composables/useModalFocus.js';

const props = defineProps({
  open: { type: Boolean, default: false },
  currentBackupEnabled: { type: Boolean, default: true },
  autoSaveIntervals: { type: Array, default: () => [1, 5, 30, 60] }
});

const emit = defineEmits([
  'close',
  'update-current-backup',
  'update-auto-save-interval',
  'normalize-auto-save-intervals',
  'add-auto-save-interval',
  'remove-auto-save-interval'
]);
const dialogRef = ref(null);
useModalFocus(toRef(props, 'open'), dialogRef, () => emit('close'));
</script>

<style scoped>
.app-preferences-backdrop {
  position: fixed;
  inset: 0;
  z-index: 960;
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--scrim);
}

.app-preferences-modal {
  width: min(680px, 100%);
  max-height: calc(100vh - 48px);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
}

.app-preferences-section {
  display: grid;
  gap: 10px;
  min-height: 0;
  margin-top: 0;
  padding: 16px 4px 2px 0;
  border-top: 1px solid var(--line);
}

.app-preferences-body {
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  padding: 16px 2px;
}

.app-preferences-section h3 {
  margin: 0;
  font-size: 15px;
}

.app-preferences-toggle {
  display: flex;
  align-items: center;
  gap: 9px;
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
}

.app-preferences-toggle input {
  accent-color: var(--accent);
}

.app-preferences-section p {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.55;
}

.app-preferences-subtitle {
  margin-top: 4px;
  color: var(--text);
  font-size: 13px;
  font-weight: 700;
}

.app-preferences-intervals {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.app-preferences-interval-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 10px;
  align-items: center;
  color: var(--muted);
  font-size: 12px;
}

.app-preferences-interval-row .numeric-input {
  min-width: 0;
}

.app-preferences-section code {
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11px;
}

@media (max-width: 560px) {
  .app-preferences-backdrop {
    padding: 12px;
  }

  .app-preferences-modal {
    max-height: calc(100vh - 24px);
  }

  .app-preferences-intervals {
    grid-template-columns: 1fr;
  }
}
</style>
