import {
  getProjectDefinition, getProjectRoute, normalizeProjectType, parseProjectText, PARTICLE_PROJECT_EXTENSIONS
} from '../../modules/projects/project-types.js';

export const PENDING_PROJECT_KEY = 'coo-particles-shell:pending-project';
export const PENDING_GENERATOR_PROJECT_KEY = PENDING_PROJECT_KEY;

const routeCommandMap = Object.freeze({
  workbench: 'workbench',
  'project-workspace': 'project-workspace',
  composition: 'composition',
  generator: 'generator',
  plugins: 'plugins',
  pointsbuilder: 'pointsbuilder',
  'shader-builder': 'shader-builder',
  bezier: 'bezier'
});

export function getElectronShell() {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.cooParticlesShell || null;
}

export function isElectronShell() {
  return Boolean(getElectronShell()?.isElectron);
}

export function stashPendingProject(project = {}) {
  if (typeof window === 'undefined') {
    return false;
  }
  const projectType = normalizeProjectType(project.projectType || project.tool);
  if (!projectType) {
    return false;
  }
  window.sessionStorage.setItem(PENDING_PROJECT_KEY, JSON.stringify({
    ...project,
    projectType,
    loadedAt: Date.now()
  }));
  return true;
}

export function consumePendingProject(expectedType = '', openId = '') {
  if (typeof window === 'undefined') {
    return null;
  }
  const raw = window.sessionStorage.getItem(PENDING_PROJECT_KEY);
  if (!raw) {
    return null;
  }
  try {
    const pending = JSON.parse(raw);
    if (pending?.openId && pending.openId !== openId) return null;
    const projectType = normalizeProjectType(pending?.projectType || pending?.tool);
    const expected = normalizeProjectType(expectedType);
    if (expected && projectType !== expected) {
      return null;
    }
    window.sessionStorage.removeItem(PENDING_PROJECT_KEY);
    return { ...pending, projectType };
  } catch {
    window.sessionStorage.removeItem(PENDING_PROJECT_KEY);
    return null;
  }
}

export function sanitizeFileBase(raw, fallback = 'project') {
  const text = String(raw || '').trim();
  const safe = text.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/\s+/g, '_').replace(/^_+|_+$/g, '');
  return safe || fallback;
}

export function consumePendingGeneratorProject(openId) {
  return consumePendingProject('generator', openId);
}

function dispatchShellCommand(command) {
  if (typeof window === 'undefined') {
    return false;
  }
  const event = new CustomEvent('coo-shell-command', {
    cancelable: true,
    detail: command
  });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function routeNameFromCommand(command) {
  if (command?.type !== 'navigate') {
    return '';
  }
  const routeName = String(command.routeName || '').trim();
  return routeCommandMap[routeName] || '';
}

let projectOpenSequence = 0;

export function workspaceProjectFromRoute(route) {
  const id = String(route.query.workspaceProject || '');
  if (!id || typeof window === 'undefined') return null;
  try {
    return JSON.parse(window.sessionStorage.getItem(`coo-particles-shell:workspace-project:${id}`));
  } catch {
    return null;
  }
}

export async function openProjectResult(router, result) {
  if (result?.canceled || !result) return null;
  if (!result.ok) throw new Error(result.message || '无法打开项目文件。');
  const { type, payload } = parseProjectText(result.text, result.filePath || result.name || '');
  const filePath = result.writableFilePath || result.filePath || '';
  const openId = `${Date.now()}-${++projectOpenSequence}`;
  const routeName = getProjectRoute(type);
  const query = { shellOpen: openId, projectType: type };
  const managed = result.workspaceRoot && filePath && Object.hasOwn(PARTICLE_PROJECT_EXTENSIONS, type);
  if (managed) {
    query.workspaceProject = openId;
    window.sessionStorage.setItem(`coo-particles-shell:workspace-project:${openId}`, JSON.stringify({
      root: result.workspaceRoot, filePath, type
    }));
  }
  stashPendingProject({
    action: 'open',
    openId,
    projectType: type,
    filePath,
    name: managed ? getProjectDefinition(type).nameOf(payload) : result.name || '',
    text: JSON.stringify(payload)
  });
  const failure = await router.push({ name: routeName, query });
  if (failure) {
    consumePendingProject(type, openId);
    window.sessionStorage.removeItem(`coo-particles-shell:workspace-project:${openId}`);
  }
  return failure ? null : { type, payload };
}

async function fallbackOpenProject(router, command) {
  const shell = getElectronShell();
  if (!shell) {
    return;
  }

  if (command.type === 'open-recent-project' && command.filePath && shell.readTextFile) {
    const result = await shell.readTextFile(command.filePath);
    await openProjectResult(router, result);
    return;
  }

  if (command.type === 'open-project' && shell.openProjectFile) {
    const result = await shell.openProjectFile();
    await openProjectResult(router, result);
  }
}

async function returnToProjectPage(router, error = null) {
  const query = error
    ? { projectError: error?.message || String(error), at: String(Date.now()) }
    : {};
  await router.push({ name: 'workbench', query });
}

export async function dispatchProjectCloseRequest(payload = {}, target = window) {
  const responses = [];
  const event = new CustomEvent('coo-project-close-request', {
    detail: {
      action: String(payload.action || ''),
      respondWith(response) {
        responses.push(Promise.resolve(response));
      }
    }
  });
  target.dispatchEvent(event);
  if (!responses.length) {
    return { handled: false, dirty: false };
  }
  return responses[0];
}

export function installElectronShellBridge(router) {
  const shell = getElectronShell();
  if (!shell?.onCommand) {
    return () => {};
  }

  const removeCommandListener = shell.onCommand(async (payload) => {
    const command = payload && typeof payload === 'object' ? payload : {};

    if (command.type === 'new-project') {
      await router.push({ name: 'workbench', query: { create: String(Date.now()) } });
      return;
    }

    if (command.type === 'open-project' || command.type === 'open-recent-project') {
      try {
        await fallbackOpenProject(router, command);
      } catch (error) {
        await returnToProjectPage(router, error);
      }
      return;
    }

    const routeName = routeNameFromCommand(command);
    if (routeName) {
      await router.push({ name: routeName });
      return;
    }

    if (dispatchShellCommand(command)) {
      return;
    }

  });
  const removeProjectCloseListener = shell.onProjectCloseRequest
    ? shell.onProjectCloseRequest((payload) => dispatchProjectCloseRequest(payload))
    : () => {};
  let associatedQueue = Promise.resolve();
  const drainAssociatedProjects = () => {
    associatedQueue = associatedQueue.then(async () => {
      await router.isReady();
      for (const filePath of await shell.takeAssociatedProjects()) {
        try {
          await fallbackOpenProject(router, { type: 'open-recent-project', filePath });
        } catch (error) {
          window.alert(error?.message || String(error));
        }
      }
    }).catch((error) => console.error('Unable to open associated project:', error));
  };
  const removeAssociatedListener = shell.onAssociatedProjects?.(drainAssociatedProjects);
  if (shell.takeAssociatedProjects) drainAssociatedProjects();
  return () => {
    removeCommandListener();
    removeProjectCloseListener();
    removeAssociatedListener?.();
  };
}
