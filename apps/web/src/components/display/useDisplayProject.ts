import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, onBeforeRouteUpdate, onBeforeRouteLeave } from 'vue-router';
import { consumePendingProject, getElectronShell, workspaceProjectFromRoute } from '../../services/shell/electron-shell.js';
import { getProjectRepository } from '../../services/repositories/project-repository.js';
import { parseProjectText } from '../../modules/projects/project-types.js';
import { createDisplayProject, normalizeDisplayProject } from '../../modules/display/scene';
import { generateDisplayKotlin } from '../../modules/display/kotlin';

function download(name: string, text: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function useDisplayProject() {
  const route = useRoute();
  const shell = getElectronShell();
  const repo = getProjectRepository();
  const managed = workspaceProjectFromRoute(route);
  const root = managed?.root || '';
  const locationKey = `cpd:location:${route.fullPath}`;
  const ready = ref(false);
  const project = ref(createDisplayProject('NewDisplay'));
  const error = ref('');
  const notice = ref('');
  const dragging = ref(false);
  let path = '';
  let recordId = '';
  let lastSaved = '';
  let timer: ReturnType<typeof setTimeout>;
  let queue = Promise.resolve(true);
  const history: string[] = [];
  const cursor = ref(-1);
  const undoable = computed(() => cursor.value > 0);
  const redoable = computed(() => cursor.value >= 0 && cursor.value < history.length - 1);

  function remember() {
    if (!ready.value || dragging.value) return;
    const text = JSON.stringify(project.value);
    if (history[cursor.value] === text) return;
    history.splice(cursor.value + 1);
    history.push(text);
    if (history.length > 80) history.shift();
    cursor.value = history.length - 1;
  }
  function step(delta: number) {
    if (dragging.value) return;
    remember();
    const next = cursor.value + delta;
    if (history[next]) {
      cursor.value = next;
      project.value = JSON.parse(history[next]);
      error.value = '';
    }
  }
  function cancel() {
    if (!dragging.value) return;
    project.value = JSON.parse(history[cursor.value]);
    dragging.value = false;
  }
  function rememberLocation() {
    sessionStorage.setItem(locationKey, JSON.stringify({ filePath: path, recordId }));
  }
  function save() {
    clearTimeout(timer);
    if (!ready.value) return Promise.resolve(true);
    const text = JSON.stringify(project.value, null, 2);
    queue = queue.then(async () => {
      if (text === lastSaved) {
        notice.value = '已保存';
        return true;
      }
      const payload = normalizeDisplayProject(JSON.parse(text));
      if (path && shell) {
        const result = await shell.saveProjectFile({ filePath: path, text });
        if (!result.ok) throw new Error(result.message || '保存失败');
      }
      if (recordId || !path) {
        recordId = (await repo.save({ id: recordId || undefined, tool: 'display', name: payload.projectName, filePath: path, payload })).id;
        rememberLocation();
      }
      lastSaved = text;
      if (text === JSON.stringify(project.value, null, 2)) notice.value = '已保存';
      return true;
    }).catch(reason => {
      error.value = `保存失败：${reason.message}`;
      return false;
    });
    return queue;
  }
  async function command(type: string) {
    if (!ready.value) return;
    error.value = '';
    try {
      const name = project.value.projectName;
      if (type === 'save-as-project' && shell) {
        await queue;
        const result = await shell.saveProjectFile({ forceDialog: true, defaultPath: `${name}.cpd`, text: JSON.stringify(project.value, null, 2) });
        if (result.canceled) return;
        if (!result.ok) throw new Error(result.message || '另存失败');
        if (!root) {
          path = result.filePath;
          rememberLocation();
        }
        notice.value = '已另存';
        return;
      }
      if (!await save()) return;
      if (type !== 'export-kotlin') {
        if (!shell) download(`${name}.cpd`, lastSaved);
        return;
      }
      if (root) {
        const lookup = await shell.getWorkspaceExportTarget(path);
        if (!lookup?.ok || !lookup.target) throw new Error(lookup?.message || '找不到 Kotlin 导出位置。');
        const { name, packageName } = lookup.target;
        const code = generateDisplayKotlin({ ...project.value, projectName: name, packageName });
        let result = await shell.exportWorkspaceKotlin(path, code, { overwrite: false });
        if (result.conflict) {
          const { choice } = await shell.confirmWorkspaceOverwrite(path);
          if (!['once', 'all'].includes(choice)) return;
          result = await shell.exportWorkspaceKotlin(path, code, { overwrite: true });
        }
        if (!result.ok) throw new Error(result.message);
      } else download(`${name}.kt`, generateDisplayKotlin(project.value));
      notice.value = '已导出 Kotlin';
    } catch (reason) { error.value = String(reason); }
  }
  function close(event: Event) {
    (event as CustomEvent).detail.respondWith(save().then(ok => ({ ok, handled: true, dirty: !ok, autoSaved: ok, message: ok ? '' : error.value })));
  }
  function handleCommand(event: Event) {
    const type = (event as CustomEvent).detail.type;
    if (['save-project', 'save-as-project', 'export-kotlin'].includes(type)) {
      event.preventDefault();
      void command(type);
    }
  }
  watch([project, dragging], () => {
    if (!ready.value) return;
    clearTimeout(timer);
    if (dragging.value) return;
    remember();
    notice.value = lastSaved === JSON.stringify(project.value, null, 2) ? '已保存' : '未保存';
    timer = setTimeout(save, 400);
  }, { deep: true });
  onBeforeRouteLeave(save);
  onBeforeRouteUpdate(save);
  onMounted(async () => {
    try {
      const pending = consumePendingProject('display', String(route.query.shellOpen || route.query.shellNew || ''));
      const saved = JSON.parse(sessionStorage.getItem(locationKey) || '{}');
      path = pending?.filePath || managed?.filePath || saved.filePath || '';
      recordId = pending?.projectId || String(route.query.projectId || saved.recordId || '');
      let payload;
      if (pending?.text) payload = parseProjectText(pending.text, path).payload;
      else if (path && shell) {
        const result = await shell.readTextFile(path, { addToRecent: false });
        if (!result.ok) throw new Error(result.message);
        payload = parseProjectText(result.text, path).payload;
      } else if (recordId) {
        const record = await repo.get('display', recordId);
        if (!record) throw new Error('找不到展示素材，请重新选择工程');
        payload = record.payload;
      } else payload = project.value;
      project.value = normalizeDisplayProject(payload);
      if (recordId || path) lastSaved = JSON.stringify(project.value, null, 2);
      rememberLocation();
      ready.value = true;
      remember();
    } catch (reason) { error.value = String(reason); }
  });
  onMounted(() => {
    window.addEventListener('coo-project-close-request', close);
    window.addEventListener('coo-shell-command', handleCommand);
  });
  onBeforeUnmount(() => {
    clearTimeout(timer);
    window.removeEventListener('coo-project-close-request', close);
    window.removeEventListener('coo-shell-command', handleCommand);
  });
  return { project, root, ready, error, notice, dragging, command, cancel, step, undoable, redoable };
}
