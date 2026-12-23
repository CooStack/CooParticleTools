<template>
  <header v-if="visible" class="app-titlebar" :style="barStyle">
    <div class="app-titlebar-drag" @dblclick="windowCommand('toggle-maximize')">
      <img class="app-titlebar-mark" src="/coo-particles.svg" width="20" height="20" alt="" draggable="false" />
      <span class="app-titlebar-name">{{ appName }}</span>
    </div>

    <nav ref="menuRef" class="app-titlebar-menu" aria-label="应用菜单">
      <div v-for="menu in model" :key="menu.id" class="app-titlebar-menu-slot">
        <button
          type="button"
          class="app-titlebar-menu-button"
          :class="{ open: openMenuId === menu.id }"
          :aria-expanded="openMenuId === menu.id"
          aria-haspopup="menu"
          @click="toggleMenu(menu.id)"
          @mouseenter="hoverMenu(menu.id)"
        >{{ menu.label }}</button>

        <Transition name="ui-menu" @before-leave="el => el.inert = true">
        <div v-if="openMenuId === menu.id" class="app-titlebar-dropdown" role="menu">
          <template v-for="(item, index) in menu.items" :key="item.id || `sep-${index}`">
            <div v-if="item.type === 'separator'" class="app-titlebar-separator" role="separator"></div>

            <div v-else-if="item.items" class="app-titlebar-submenu-slot">
              <button
                type="button"
                class="app-titlebar-item"
                role="menuitem"
                aria-haspopup="menu"
                :aria-expanded="openSubmenuId === item.id"
                @click.stop="toggleSubmenu(item.id)"
                @mouseenter="openSubmenuId = item.id"
              >
                <SharedIcon :name="menuIcons[item.id] || 'folder'" />
                <span class="app-titlebar-item-label">{{ item.label }}</span>
                <SharedIcon class="app-titlebar-item-arrow" name="chevron-right" />
              </button>

              <Transition name="ui-menu" @before-leave="el => el.inert = true">
              <div v-if="openSubmenuId === item.id" class="app-titlebar-dropdown app-titlebar-dropdown--nested" role="menu">
                <template v-for="(sub, subIndex) in item.items" :key="sub.id || `sub-sep-${subIndex}`">
                  <div v-if="sub.type === 'separator'" class="app-titlebar-separator" role="separator"></div>
                  <button
                    v-else
                    type="button"
                    class="app-titlebar-item"
                    role="menuitem"
                    :disabled="sub.enabled === false"
                    :title="sub.sublabel || ''"
                    @click="invoke(sub)"
                  >
                    <SharedIcon :name="menuIcons[sub.id] || 'file-code'" />
                    <span class="app-titlebar-item-label">{{ sub.label }}</span>
                  </button>
                </template>
              </div>
              </Transition>
            </div>

            <button
              v-else
              type="button"
              class="app-titlebar-item"
              role="menuitem"
              :disabled="item.enabled === false"
              @click="invoke(item)"
            >
              <SharedIcon v-if="menuIcons[item.id]" :name="menuIcons[item.id]" />
              <span class="app-titlebar-item-label">{{ item.label }}</span>
              <span v-if="item.accelerator" class="app-titlebar-item-key">{{ formatAccelerator(item.accelerator) }}</span>
            </button>
          </template>
        </div>
        </Transition>
      </div>
    </nav>

    <div class="app-titlebar-spacer" @dblclick="windowCommand('toggle-maximize')"></div>
    <div v-if="shell?.runWindowCommand" class="app-window-controls" role="group" aria-label="窗口控制">
      <button type="button" class="app-window-button" aria-label="最小化窗口" title="最小化" @click="windowCommand('minimize')"><SharedIcon name="minus" /></button>
      <button type="button" class="app-window-button" :aria-label="restoreWindow ? '还原窗口' : '最大化窗口'" :title="restoreWindow ? '还原' : '最大化'" @click="windowCommand('toggle-maximize')"><SharedIcon :name="restoreWindow ? 'copy' : 'square'" /></button>
      <button type="button" class="app-window-button app-window-button--close" aria-label="关闭窗口" title="关闭" @click="windowCommand('close')"><SharedIcon name="x" /></button>
    </div>
  </header>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { getElectronShell } from '../services/shell/bridge.js';
import SharedIcon from './SharedIcon.vue';

const shell = getElectronShell();
const menuIcons = {
  'new-project': 'plus', 'open-project': 'folder-open', 'recent-projects': 'coo-history',
  'clear-recent-projects': 'coo-clear', 'open-particle-workspace': 'coo-workspace',
  'save-project': 'save', 'save-as-project': 'coo-save-as', 'export-kotlin': 'download',
  'open-preferences': 'settings-2', 'goto-workbench': 'coo-workspace',
  'goto-independent-projects': 'coo-projects', 'goto-plugins': 'coo-plugin', quit: 'coo-exit',
  reload: 'rotate-cw', 'toggle-devtools': 'file-code', 'zoom-reset': 'coo-focus',
  'zoom-in': 'plus', 'zoom-out': 'minus', 'toggle-fullscreen': 'maximize'
};
const model = ref([]);
const chrome = ref(null);
const openMenuId = ref('');
const openSubmenuId = ref('');
const menuRef = ref(null);
let disposeMenuModel = null;
let disposeWindowState = null;
let disposed = false;
let windowStateRevision = 0;
const windowState = ref({ maximized: false, fullScreen: false });
const restoreWindow = computed(() => windowState.value.maximized || windowState.value.fullScreen);

const visible = computed(() => Boolean(chrome.value?.customTitleBar));
const barHeight = computed(() => chrome.value?.titleBarHeight || 34);
/*
 * The height the shell must reserve. 0 until the IPC handshake resolves, so the
 * shell can watch this reactively instead of guessing at mount time (guessing is
 * what left the first paint laid out underneath the title bar).
 */
const reservedHeight = computed(() => (visible.value ? barHeight.value : 0));
const appName = computed(() => chrome.value?.appName || 'CooParticlesAPI Tools');
const isMac = computed(() => chrome.value?.platform === 'darwin');
const barStyle = computed(() => ({
  height: `${barHeight.value}px`
}));

function formatAccelerator(raw) {
  const text = String(raw || '');
  if (!text) return '';
  if (isMac.value) {
    return text
      .replace(/CommandOrControl|CmdOrCtrl|Command|Cmd/g, '⌘')
      .replace(/Shift/g, '⇧')
      .replace(/Alt|Option/g, '⌥')
      .replace(/Control|Ctrl/g, '⌃')
      .replace(/\+/g, '');
  }
  return text.replace(/CommandOrControl|CmdOrCtrl|Command|Cmd/g, 'Ctrl');
}

function closeMenus() {
  openMenuId.value = '';
  openSubmenuId.value = '';
}

async function windowCommand(command) {
  closeMenus();
  try {
    const result = await shell?.runWindowCommand?.(command);
    if (!disposed && result?.ok && command !== 'close') windowState.value = result;
  } catch {
    // The window may already be closing.
  }
}

function toggleMenu(id) {
  openSubmenuId.value = '';
  openMenuId.value = openMenuId.value === id ? '' : id;
}

// Once one menu is open, hovering the siblings switches between them — standard
// menu-bar behaviour.
function hoverMenu(id) {
  if (!openMenuId.value || openMenuId.value === id) return;
  openSubmenuId.value = '';
  openMenuId.value = id;
}

function toggleSubmenu(id) {
  openSubmenuId.value = openSubmenuId.value === id ? '' : id;
}

async function invoke(item) {
  if (!item || item.enabled === false) return;
  closeMenus();
  await shell?.runMenuCommand?.(item.id);
}

function handlePointerDown(event) {
  if (!openMenuId.value) return;
  if (menuRef.value?.contains(event.target)) return;
  closeMenus();
}

function handleKeydown(event) {
  if (event.key === 'Escape' && openMenuId.value) {
    event.preventDefault();
    closeMenus();
  }
}

onMounted(async () => {
  if (!shell?.getWindowChrome) return;
  disposeWindowState = shell.onWindowState?.((state) => {
    windowStateRevision += 1;
    windowState.value = state;
  }) || null;
  try {
    chrome.value = await shell.getWindowChrome();
  } catch {
    chrome.value = null;
    return;
  }
  try {
    const revision = windowStateRevision;
    const state = await shell.getWindowState?.();
    if (!disposed && state && revision === windowStateRevision) windowState.value = state;
    model.value = (await shell.getMenuModel?.()) || [];
  } catch {
    // Window controls remain available even when loading the menu fails.
  }
  if (disposed) return;
  disposeMenuModel = shell.onMenuModel?.((next) => {
    if (Array.isArray(next)) model.value = next;
  }) || null;
  document.addEventListener('pointerdown', handlePointerDown, true);
  document.addEventListener('keydown', handleKeydown, true);
});

onBeforeUnmount(() => {
  disposed = true;
  disposeWindowState?.();
  disposeMenuModel?.();
  document.removeEventListener('pointerdown', handlePointerDown, true);
  document.removeEventListener('keydown', handleKeydown, true);
});

defineExpose({ visible, reservedHeight });
</script>

<style scoped>
.app-titlebar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 900;
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid var(--line);
  background: var(--panel);
  color: var(--text);
  user-select: none;
  /* Sits above the page, so it inherits whatever theme the page is wearing. */
  backdrop-filter: blur(12px);
}

.app-titlebar-drag {
  flex: 0 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  /* Everything except the buttons is a window drag handle. */
  -webkit-app-region: drag;
  app-region: drag;
}

.app-titlebar-mark {
  flex: none;
  pointer-events: none;
}

.app-titlebar-name {
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.app-titlebar-menu {
  flex: 0 0 auto;
  display: flex;
  align-items: stretch;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

.app-titlebar-menu-slot,
.app-titlebar-submenu-slot {
  position: relative;
  display: flex;
  align-items: stretch;
}

.app-titlebar-menu-button {
  padding: 0 8px;
  margin: 3px 1px;
  border: 0;
  border-radius: var(--radius3);
  color: var(--muted);
  background: transparent;
  font-size: 12px;
  transition: background var(--speed) ease, color var(--speed) ease;
}

.app-titlebar-menu-button:hover,
.app-titlebar-menu-button.open {
  color: var(--text);
  background: var(--hover-veil);
}

.app-titlebar-menu-button.open {
  box-shadow: inset 0 -2px 0 var(--accent);
}

.app-titlebar-spacer {
  flex: 1 1 auto;
  -webkit-app-region: drag;
  app-region: drag;
}

.app-window-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  flex: 0 0 auto;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
.app-window-button {
  display: grid;
  place-items: center;
  width: 34px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius3);
  background: var(--card2);
  color: var(--text);
  cursor: pointer;
}
.app-window-button:hover { background: var(--hover-veil); border-color: var(--line2); }
.app-window-button--close:hover { background: color-mix(in srgb, var(--danger) 22%, var(--panel)); border-color: var(--danger); }
.app-window-button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (max-width: 540px) {
  .app-titlebar-name { display: none; }
  .app-titlebar-drag { padding-inline: 6px; }
}

.app-titlebar-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  z-index: 1;
  min-width: 216px;
  padding: 5px;
  display: grid;
  gap: 1px;
  border: 1px solid var(--line2);
  border-radius: var(--radius2);
  background: var(--panel);
  box-shadow: var(--shadow);
  backdrop-filter: blur(18px);
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

.app-titlebar-dropdown--nested {
  top: -5px;
  left: 100%;
  margin-left: 2px;
}

.app-titlebar-item {
  width: 100%;
  min-height: 28px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius3);
  color: var(--text);
  background: transparent;
  font-size: 12px;
  text-align: left;
  transition: background var(--speed) ease;
}

.app-titlebar-item:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
}

.app-titlebar-item:disabled {
  color: var(--muted2);
  cursor: default;
}

.app-titlebar-item-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-titlebar-item-key {
  flex: 0 0 auto;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 11px;
}

.app-titlebar-item-arrow {
  flex: 0 0 auto;
  color: var(--muted);
}

.app-titlebar-separator {
  height: 1px;
  margin: 4px 6px;
  background: var(--line);
}
</style>
