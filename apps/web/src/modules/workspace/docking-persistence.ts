import type { SerializedDockview } from 'dockview-core';

type WorkspaceShell = {
  readPreferences?: (key: string) => Promise<unknown>;
  writePreferences?: (key: string, value: SerializedDockview) => Promise<unknown>;
};
type WorkspaceWindow = Window & { cooParticlesShell?: WorkspaceShell };
type LayoutStorage = Pick<Storage, 'getItem' | 'setItem'>;

const EDITORS = ['generator', 'composition', 'composition-compact', 'pointsbuilder', 'composition-pointsbuilder', 'shader', 'animation', 'animation-compact'];
export const dockingStorageKey = (editor: string): string => `coo-docking-workspace-v2:${editor}`;

export function migrateEmitterDockingLayout(layout: SerializedDockview): SerializedDockview {
  const keep = new Set(['objects', 'preview', 'inspector']);
  if (Object.keys(layout.panels).every(id => keep.has(id))) return layout;

  type GridNode = SerializedDockview['grid']['root'];
  type Group = NonNullable<SerializedDockview['floatingGroups']>[number]['data'];
  const groups = new Set<string>();
  function retainGroup(group: Group): Group | null {
    const views = group.views.filter(id => keep.has(id));
    if (!views.length) return null;
    groups.add(group.id);
    return { ...group, views, activeView: views.includes(group.activeView ?? '') ? group.activeView : views[0] };
  }
  function retainNode(node: GridNode): GridNode | null {
    if (Array.isArray(node.data)) {
      const data = node.data.map(retainNode).filter(node => node !== null);
      return data.length ? { ...node, data } : null;
    }
    const data = retainGroup(node.data);
    return data && { ...node, data };
  }
  function retainExternal<T extends { data: Group }>(entries: T[] = []): T[] {
    return entries.flatMap(entry => {
      const data = retainGroup(entry.data);
      return data ? [{ ...entry, data }] : [];
    });
  }
  const root = retainNode(layout.grid.root);
  if (!root) return layout;
  const floatingGroups = retainExternal(layout.floatingGroups);
  const popoutGroups = retainExternal(layout.popoutGroups);
  return {
    ...layout,
    grid: { ...layout.grid, root },
    panels: Object.fromEntries(Object.entries(layout.panels).filter(([id]) => keep.has(id))),
    floatingGroups,
    popoutGroups: popoutGroups.map(entry => ({
      ...entry,
      gridReferenceGroup: groups.has(entry.gridReferenceGroup ?? '') ? entry.gridReferenceGroup : undefined,
    })),
    activeGroup: groups.has(layout.activeGroup ?? '') ? layout.activeGroup : undefined,
  };
}

export function getWorkspaceShell(): WorkspaceShell | null {
  if (typeof window === 'undefined') return null;
  try {
    return (window as WorkspaceWindow).cooParticlesShell
      || (window.parent as WorkspaceWindow)?.cooParticlesShell || null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseLayout(value: unknown): SerializedDockview | null {
  try {
    const layout = typeof value === 'string' ? JSON.parse(value) : value;
    return isRecord(layout) && isRecord(layout.grid) && isRecord(layout.panels)
      ? layout as unknown as SerializedDockview : null;
  } catch {
    return null;
  }
}

function readCache(storage: LayoutStorage, key: string): SerializedDockview | null {
  try { return parseLayout(storage.getItem(key)); }
  catch { return null; }
}

function writeCache(storage: LayoutStorage, key: string, layout: SerializedDockview): void {
  try { storage.setItem(key, JSON.stringify(layout)); }
  catch { /* The desktop copy can still be saved when browser storage is unavailable. */ }
}

export async function persistDockingLayout(
  key: string, layout: SerializedDockview,
  storage: LayoutStorage = window.localStorage, shell: WorkspaceShell | null = getWorkspaceShell(),
): Promise<void> {
  writeCache(storage, key, layout);
  if (!shell?.writePreferences) return;
  const result = await shell.writePreferences(key, layout);
  if (isRecord(result) && result.ok === false) {
    throw new Error(String(result.message || 'Workspace layout could not be saved.'));
  }
}

/** Populate the synchronous Dockview cache before mounting any editor. */
export async function hydrateDockingWorkspaces(
  storage: LayoutStorage = window.localStorage, shell: WorkspaceShell | null = getWorkspaceShell(),
): Promise<void> {
  if (!shell?.readPreferences) return;
  const readPreferences = shell.readPreferences;
  await Promise.all(EDITORS.map(async editor => {
    const key = dockingStorageKey(editor);
    try {
      const result = await readPreferences(key);
      if (isRecord(result) && result.ok === false) return;
      const durable = parseLayout(isRecord(result) && result.ok === true ? result.value : result);
      // Re-read after IPC: an edit made while loading must win over the disk copy.
      const current = readCache(storage, key);
      if (current) {
        if (JSON.stringify(current) !== JSON.stringify(durable)) {
          await persistDockingLayout(key, current, storage, shell);
        }
      } else if (durable) {
        writeCache(storage, key, durable);
      }
    } catch {
      // A failed desktop read must not prevent the editor from using its cache.
    }
  }));
}
