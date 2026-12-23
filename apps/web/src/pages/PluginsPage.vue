<template>
  <div class="plugins-workspace">
    <WorkspaceNav />
    <div class="plugins-page">
    <header class="plugins-header surface">
      <div>
        <h1>插件</h1>
        <p>{{ plugins.length }} 个插件</p>
      </div>
      <button type="button" :disabled="loading" @click="loadPlugins(true)"><SharedIcon name="rotate-cw" />{{ loading ? '加载中...' : '重新加载' }}</button>
    </header>

    <main class="plugins-main">
      <section class="plugins-section">
        <div v-if="loading" class="empty-state">加载中...</div>
        <div v-else-if="error" class="empty-state error">{{ error }}</div>
        <div v-else-if="!plugins.length" class="empty-state"><SharedIcon name="coo-plugin" /> 暂无插件。</div>

        <div v-else class="plugin-list">
          <article v-for="plugin in plugins" :key="plugin.id" class="plugin-row">
            <div class="plugin-main">
              <div>
                <strong>{{ plugin.name || plugin.id }}</strong>
                <small>{{ plugin.id }} · {{ plugin.version || '0.0.0' }}</small>
              </div>
              <span :class="['plugin-status', plugin.enabled ? 'enabled' : 'disabled']">
                <SharedIcon :name="plugin.enabled ? 'coo-check' : 'minus'" />
                {{ plugin.enabled ? '已启用' : '已停用' }}
              </span>
            </div>

            <p v-if="plugin.error" class="plugin-error">{{ plugin.error }}</p>
            <div class="plugin-path">{{ plugin.root }}</div>
            <div v-if="plugin.routes?.length" class="route-list">
              <span v-for="route in plugin.routes" :key="route">{{ route }}</span>
            </div>
          </article>
        </div>
      </section>
    </main>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { http } from '../services/api/http.js';
import WorkspaceNav from '../components/WorkspaceNav.vue';
import SharedIcon from '../components/SharedIcon.vue';

const plugins = ref([]);
const loading = ref(false);
const error = ref('');

async function loadPlugins(reload = false) {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const result = await http(reload ? '/plugins/reload' : '/plugins', reload ? { method: 'POST', body: '{}' } : undefined);
    plugins.value = Array.isArray(result?.items) ? result.items : [];
  } catch (caught) {
    error.value = caught?.message || String(caught);
  } finally {
    loading.value = false;
  }
}

onMounted(() => loadPlugins());
</script>

<style scoped>
.plugins-workspace {
  min-height: var(--app-vh);
  display: grid;
  grid-template-columns: 192px minmax(0, 1fr);
  gap: 12px;
  padding: 12px;
}
.plugins-page { min-width: 0; }
@media (max-width: 820px) {
  .plugins-workspace { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
}
.plugins-page {
  min-height: 0;
  color: var(--text);
  background:
    radial-gradient(1100px 760px at 6% -6%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 56%),
    var(--bg);
}

.plugins-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 28px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel);
}

.plugins-header h1 {
  margin: 6px 0 0;
}

.plugins-header p {
  margin: 8px 0 0;
  color: var(--muted);
}

.back-link {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  transition: color var(--speed) ease;
}

.back-link:hover {
  color: var(--text);
}

.plugins-header button, .plugin-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.plugins-header button {
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius2);
  background: var(--card);
  color: var(--text);
  transition: background var(--speed) ease, border-color var(--speed) ease;
}

.plugins-header button:hover {
  border-color: var(--line2);
  background: color-mix(in srgb, var(--card) 88%, var(--hover-veil));
}

.plugins-header button:focus-visible {
  outline: 2px solid var(--focus-color, var(--accent));
  outline-offset: 2px;
}

.plugins-main {
  width: 100%;
  padding: 28px;
}

.plugins-section {
  padding: 0;
}

.plugins-section-head,
.plugin-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.plugins-section-head h2 {
  margin: 0;
  font-size: 17px;
}

.plugins-section-head small,
.plugin-main small,
.plugin-path {
  color: var(--muted);
}

.plugin-list {
  display: grid;
  gap: 8px;
  margin-top: 14px;
}

.plugin-row {
  border: 1px solid var(--line);
  border-radius: var(--radius2);
  background: var(--panel2);
  padding: 14px;
  transition: background var(--speed) ease, border-color var(--speed) ease;
}

.plugin-row:hover {
  border-color: var(--line2);
  background: color-mix(in srgb, var(--panel2) 88%, var(--hover-veil));
}

.plugin-main small {
  display: block;
  margin-top: 3px;
  font-family: var(--font-mono);
  font-size: 11px;
}

.plugin-status {
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 9px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
}

.plugin-status.enabled {
  color: var(--ok);
  border-color: var(--ok);
  background: var(--card);
}

.plugin-status.disabled {
  color: var(--muted);
  background: var(--card2);
}

.plugin-error {
  color: var(--danger-text, var(--danger));
}

.plugin-path {
  margin-top: 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 11px;
}

.route-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.route-list span {
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card2);
  color: var(--muted);
  padding: 3px 9px;
  font-family: var(--font-mono);
  font-size: 11px;
}

.empty-state {
  margin-top: 14px;
  color: var(--muted);
}

.empty-state.error {
  color: var(--danger-text, var(--danger));
}

@media (max-width: 760px) {
  .plugins-header,
  .plugin-main {
    display: grid;
  }
}

</style>
