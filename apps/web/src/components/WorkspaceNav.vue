<template>
  <aside class="workspace-nav surface">
    <RouterLink class="workspace-brand" :to="{ name: workspaceAvailable ? 'project-workspace' : 'workbench' }">
      <img src="/coo-particles.svg" width="34" height="34" alt="" draggable="false" />
      <span>CooParticles <small>Tools</small></span>
    </RouterLink>
    <nav aria-label="工作区导航">
      <RouterLink v-if="workspaceAvailable" :to="{ name: 'project-workspace' }"><SharedIcon name="coo-workspace" />项目工作区</RouterLink>
      <RouterLink :to="{ name: 'workbench' }"><SharedIcon name="coo-projects" />{{ workspaceAvailable ? '独立项目' : '项目' }}</RouterLink>
      <RouterLink :to="{ name: 'generator' }"><SharedIcon name="coo-generator" />发射器工作台</RouterLink>
      <RouterLink :to="{ name: 'plugins' }"><SharedIcon name="coo-plugin" />插件</RouterLink>
    </nav>
    <button class="workspace-preferences" type="button" @click="openAppPreferences"><SharedIcon name="settings-2" />首选项</button>
  </aside>
</template>

<script setup>
import { getElectronShell } from '../services/shell/bridge.js';
import SharedIcon from './SharedIcon.vue';

const workspaceAvailable = Boolean(getElectronShell()?.listParticleWorkspace);

function openAppPreferences() {
  window.dispatchEvent(new CustomEvent('coo-shell-command', {
    detail: { type: 'open-preferences' }
  }));
}
</script>

<style scoped>
.workspace-nav {
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
  padding: 24px 12px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel);
  backdrop-filter: var(--glass-blur, none);
}
.workspace-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 6px;
  color: var(--text);
  font-size: 16px;
  font-weight: 700;
}
.workspace-brand small {
  display: block;
  margin-top: 4px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
}
nav { display: grid; gap: 4px; }
nav a, .workspace-preferences {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 36px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius2);
  background: transparent;
  color: var(--muted);
  font: inherit;
  text-align: left;
}
nav a:hover, .workspace-preferences:hover { color: var(--text); background: var(--hover-veil); }
nav a.router-link-active {
  color: var(--text);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  box-shadow: inset 2px 0 var(--accent);
}
.workspace-preferences { margin-top: auto; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 820px) {
  .workspace-nav {
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    padding: 12px;
  }
  .workspace-brand { font-size: 14px; }
  .workspace-brand img { width: 26px; height: 26px; }
  .workspace-brand small { display: none; }
  nav { display: flex; flex-wrap: wrap; }
  .workspace-preferences { margin: 0 0 0 auto; }
}
</style>
