export type MinecraftKind = 'block' | 'item';
export type MinecraftBlockState = Record<string, string>;
export type MinecraftSelection = { kind: MinecraftKind; id: string; state?: MinecraftBlockState };
export type MinecraftResource = { kind: MinecraftKind; id: string; name: string; label: string; properties?: Record<string, [string, string[]]> };
export type WorkspaceMinecraftClient = { source: 'builtin' | 'local'; sourcePath?: string } & (
  { status: 'ready'; version: string; revision: string } | { status: 'invalid'; message: string }
);
type Catalog = { revision: string; locale: 'zh_cn' | 'en_us'; resources: MinecraftResource[]; animatedTextures: string[] };
type Result<T> = { ok: true } & T | { ok: false; message: string };
type MinecraftShell = {
  listWorkspaceMinecraftResources(root: string): Promise<Result<Catalog>>;
  readWorkspaceMinecraftResource(input: { root: string; path: string; revision: string }): Promise<Result<{ bytes: Uint8Array }>>;
};

export const minecraftResourceDragType = 'application/x-minecraft-resource';
export const minecraftSourceChanged = 'minecraft-source-changed';

export function resourceLocation(id: string): [string, string] {
  const parts = id.includes(':') ? id.split(':') : ['minecraft', id];
  if (parts.length !== 2 || !/^[a-z0-9_.-]+$/.test(parts[0]) || !/^[a-z0-9_./-]+$/.test(parts[1])
    || parts[1].split('/').some(part => !part || part === '.' || part === '..')) throw new Error(`Minecraft 资源 ID 无效：${id}`);
  return [parts[0], parts[1]];
}

export function resourcePath(id: string, directory: string, extension: string): string {
  const [namespace, name] = resourceLocation(id);
  return `assets/${namespace}/${directory}/${name}.${extension}`;
}

export type MinecraftSource = {
  catalog: Catalog;
  read(path: string): Promise<Uint8Array>;
};

const sources = new Map<string, Promise<MinecraftSource>>();
let changes: BroadcastChannel | undefined;

function shellAPI(): MinecraftShell {
  const host = window as Window & { cooParticlesShell?: MinecraftShell };
  if (!host.cooParticlesShell?.listWorkspaceMinecraftResources) throw new Error('请在 Electron 桌面端使用 Minecraft 资源预览');
  return host.cooParticlesShell;
}

function sourceChanges(): BroadcastChannel {
  if (!changes) {
    changes = new BroadcastChannel(minecraftSourceChanged);
    changes.onmessage = ({ data }) => {
      if (typeof data === 'string') invalidateSource(data);
    };
  }
  return changes;
}

export function getMinecraftSource(root: string): Promise<MinecraftSource> {
  const previous = sources.get(root);
  if (previous) return previous;
  const request = (async () => {
    const shell = shellAPI();
    sourceChanges();
    const result = await shell.listWorkspaceMinecraftResources(root);
    if (!result.ok) throw new Error(result.message);
    return {
      catalog: result,
      async read(path: string) {
        const resource = await shell.readWorkspaceMinecraftResource({ root, path, revision: result.revision });
        if (!resource.ok) throw new Error(resource.message);
        return resource.bytes;
      }
    };
  })();
  sources.set(root, request);
  void request.catch(() => { if (sources.get(root) === request) sources.delete(root); });
  return request;
}

function invalidateSource(root: string): void {
  sources.delete(root);
  window.dispatchEvent(new CustomEvent(minecraftSourceChanged, { detail: { root } }));
}

export function refreshMinecraftSource(root: string): void {
  invalidateSource(root);
  sourceChanges().postMessage(root);
}

export function defaultBlockState(resource: MinecraftResource): MinecraftBlockState {
  return Object.fromEntries(Object.entries(resource.properties ?? {}).map(([key, [value]]) => [key, value]));
}
