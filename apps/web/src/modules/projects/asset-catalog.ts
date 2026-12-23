import { classifyProjectData, parseProjectText, projectTypeFromFileName } from './project-format.ts';
import { workspacePackages, type WorkspaceModule } from './workspace-files.ts';

type AssetType = 'generator' | 'composition' | 'display';
interface CatalogEntry {
  key: string;
  type: AssetType | '';
  name: string;
  filePath?: string;
  modulePath?: string;
  packageName?: string;
  record?: string;
}

interface WorkspaceReader {
  listParticleWorkspace(): Promise<{ ok: true; root: string; modules: WorkspaceModule[] } | { ok: false; message: string }>;
  readTextFile(path: string, options: { addToRecent: false }): Promise<{ ok: true; text: string } | { ok: false; message: string }>;
}

interface ProjectReader {
  list(): Promise<{ id: string; tool: string; name: string; filePath?: string }[]>;
  get(tool: string, id: string): Promise<unknown>;
}

function isAssetType(type: string | undefined): type is AssetType {
  return type === 'generator' || type === 'composition' || type === 'display';
}

export async function assetCatalog(shell: WorkspaceReader | null, repository: ProjectReader | null, root = ''): Promise<CatalogEntry[]> {
  if (!root) {
    if (!repository) throw new Error('无法读取独立项目列表。');
    const items = await repository.list();
    return items.flatMap(({ tool, id, name, filePath }) => isAssetType(tool)
      ? [{ key: id, type: tool, name, record: id, filePath }] : []);
  }
  if (!shell) throw new Error('无法读取工作区列表。');
  const workspace = await shell.listParticleWorkspace();
  if (!workspace.ok) throw new Error(workspace.message || '绑定工作区已切换。');
  if (workspace.root !== root) throw new Error('绑定工作区已切换。');
  const prefixLength = root.replace(/[\\/]$/, '').length + 1;
  return workspacePackages(workspace.modules).flatMap(({ modulePath, packageName, files }) => files.map(file => {
    const type = projectTypeFromFileName(file.name);
    // 非素材也要保留：动画按自己的文件路径定位新建素材的模块和包。
    return { ...file, type: isAssetType(type) ? type : '', name: file.name.replace(/\.[^.]+$/, ''),
      modulePath, packageName, key: file.filePath.replaceAll('\\', '/').slice(prefixLength) };
  }));
}

export async function readAsset(item: CatalogEntry, shell: WorkspaceReader | null, repository: ProjectReader | null) {
  if (item.filePath && shell) {
    const result = await shell.readTextFile(item.filePath, { addToRecent: false });
    if (!result.ok) throw new Error(result.message);
    return parseProjectText(result.text, item.filePath);
  }
  const record = item.record && await repository?.get(item.type, item.record);
  if (!record) throw new Error(`找不到素材 ${item.name}`);
  return classifyProjectData(record);
}
