import { normalizePointsBuilderProject } from '../pointsbuilder/defaults.js';
import { POINTS_NODE_KINDS } from '../pointsbuilder/kinds.js';
import { particleProjectPathKey } from '../projects/particle-project-tree.js';
import { projectTypeFromFileName } from '../projects/project-types.js';
import { arrayPoints, createArray, type DisplayArray, type DisplayNode, type DisplayProject } from './scene';

export type ArrayBuilder = DisplayArray['builder'];

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
}

export function readArrayBuilder(input: unknown, fallbackName?: string): ArrayBuilder {
  const document = record(record(input)?.payload ?? input);
  const state = record(document?.state ?? document);
  const root = record(state?.root);
  const tool = document?.tool;
  if (!document || !state || !Array.isArray(root?.children) || (tool && tool !== 'pointsbuilder' && tool !== 'composition-pointsbuilder')) {
    throw new Error('请选择有效的 PointsBuilder 工程（.cpb、.cp 或 .json）');
  }
  function verifyNodes(nodes: unknown[]) {
    for (const value of nodes) {
      const node = record(value);
      if (!node || typeof node.kind !== 'string' || (node.params !== undefined && !record(node.params))) {
        throw new Error('点集中有无效的构造卡片');
      }
      if (node.children !== undefined) {
        if (!Array.isArray(node.children)) throw new Error('构造卡片的子节点无效');
        verifyNodes(node.children);
      }
    }
  }
  verifyNodes(root.children);
  const builder = normalizePointsBuilderProject({ ...document, name: document.name || document.projectName || fallbackName, state });
  const unsupported = (nodes: typeof builder.state.root.children): string | undefined => {
    for (const node of nodes) {
      if (!Object.hasOwn(POINTS_NODE_KINDS, node.kind)) return node.kind;
      const child = unsupported(node.children);
      if (child) return child;
    }
  };
  const kind = unsupported(builder.state.root.children);
  if (kind) throw new Error(`点集包含不支持的构造卡片 ${kind}`);
  return builder;
}

export function validatedArrayPoints(builder: ArrayBuilder) {
  const points = arrayPoints(createArray(builder));
  if (points.some(point => ![point.x, point.y, point.z].every(Number.isFinite))) throw new Error('点集产生了无效坐标');
  return points;
}

export function arrayReferences(project: DisplayProject, node: DisplayNode) {
  // 成员标识的每个片段对应层级中的一个排列，包含后代的成员轨道或目标引用。
  const depths = new Map<string, number>();
  const level = (n: DisplayNode): number => n.parentId ? level(project.nodes.find(parent => parent.id === n.parentId)!) + Number(!!n.array) : Number(!!n.array);
  const depth = level(node) - 1;
  depths.set(node.id, depth);
  const descendants = [node.id];
  for (const id of descendants) {
    for (const child of project.nodes.filter(n => n.parentId === id)) {
      descendants.push(child.id);
      depths.set(child.id, depth);
    }
  }
  function memberIndex(id: string) {
    const [source, ...path] = id.split('#');
    return depths.has(source) && path[depth] !== undefined ? Number(path[depth]) : null;
  }
  const tracks = project.actions.flatMap(action => action.tracks.map(track => memberIndex(track.nodeId))).filter(i => i !== null);
  const targets = project.nodes.flatMap(n => n.targetId ? [memberIndex(n.targetId)] : []).filter(i => i !== null);
  return { tracks, targets };
}

export function workspacePointSets(workspace: { root: string; modules: { path: string; tree?: WorkspacePackage; additionalTrees?: WorkspacePackage[] }[] }, root: string) {
  if (particleProjectPathKey(workspace.root) !== particleProjectPathKey(root)) throw new Error('绑定工作区已切换，请先重新打开 Display 项目。');
  function files(branch: WorkspacePackage): { filePath: string; name: string; label: string }[] {
    return [...branch.files.filter(file => projectTypeFromFileName(file.name) === 'pointsbuilder')
      .map(file => ({ ...file, label: `${branch.packageName} / ${file.name}` })), ...branch.folders.flatMap(files)];
  }
  const entries = workspace.modules.flatMap(module => (module.tree ? [module.tree, ...(module.additionalTrees ?? [])] : [])
    .flatMap(files).map(file => ({ ...file, label: module.path ? `${module.path} / ${file.label}` : file.label })));
  return [...new Map(entries.map(file => [particleProjectPathKey(file.filePath), file])).values()]
    .sort((a, b) => a.label.localeCompare(b.label));
}

interface WorkspacePackage {
  packageName: string;
  files: { name: string; filePath: string }[];
  folders: WorkspacePackage[];
}
