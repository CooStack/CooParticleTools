import { classifyProjectData, parseProjectText } from '../projects/project-types.js';
import { modulePackageTrees } from '../projects/particle-project-tree.js';

export async function assetCatalog(shell, repository, root) {
  if (!root) return (await repository.list()).filter(p => ['generator','composition','display'].includes(p.tool))
    .map(p => ({ key: p.id, type: p.tool, name: p.name, record: p.id, filePath: p.filePath }));
  const workspace = await shell.listParticleWorkspace();
  if (!workspace.ok || workspace.root !== root) throw new Error(workspace.message || '绑定工作区已切换。');
  const list = [];
  function visit(node, modulePath) {
    if (!node) return;
    for (const f of node.files) {
      const type = /\.cpe$/i.test(f.name) ? 'generator' : /\.cpc$/i.test(f.name) ? 'composition' : /\.cpd$/i.test(f.name) ? 'display' : '';
      list.push({ ...f, type, name: f.name.replace(/\.[^.]+$/, ''), modulePath, packageName: node.packageName,
        key: f.filePath.replaceAll('\\','/').slice(root.replace(/[\\/]$/, '').length + 1) });
    }
    node.folders.forEach(n => visit(n, modulePath));
  }
  workspace.modules.forEach(m => modulePackageTrees(m).forEach(tree => visit(tree, m.path)));
  return list;
}

export async function readAsset(item, shell, repository) {
  if (item.filePath && shell) {
    const result = await shell.readTextFile(item.filePath, { addToRecent: false });
    if (!result.ok) throw new Error(result.message);
    return parseProjectText(result.text, item.filePath);
  }
  const record = await repository.get(item.type, item.record);
  if (!record) throw new Error(`找不到素材 ${item.name}`);
  return classifyProjectData(record);
}
export async function resolveAssets(project, catalog, shell, repository) {
  const sources = new Map(), errorsById = new Map();
  await Promise.all(project.assets.map(async asset => {
    try {
      const item = catalog.find(f => f.key === asset.ref && f.type === asset.type);
      if (!item) throw new Error(`引用失效：${asset.ref}`);
      const { type, payload } = await readAsset(item, shell, repository);
      if (type !== asset.type) throw new Error('素材类型不匹配');
      // 工作区按文件所在的包和文件名导出素材类。
      if (item.packageName && !item.record) {
        sources.set(asset.id, type === 'generator'
          ? { ...payload, kotlin: { ...payload.kotlin, packageName: item.packageName, className: item.name } }
          : { ...payload, packageName: item.packageName, projectName: item.name });
      } else sources.set(asset.id, payload);
    } catch (e) { errorsById.set(asset.id, `${asset.name}：${e.message}`); }
  }));
  return { sources, errorsById, errors: [...errorsById.values()] };
}

export function removeAssetReferences(project, assetIds, score) {
  const removed = new Set(project.clips.filter(c => assetIds.has(c.asset)).map(c => c.id));
  const states = new Set(Array.from(removed, id => `state:${id}`));
  const waits = new Set(Array.from(removed, id => `clip:${id}`));
  // Read positions from the original schedule before detaching any followers.
  for (const {clip, start} of score.entries) {
    if (removed.has(clip.id)) continue;
    if (removed.has(clip.link?.clip)) {
      const offset = start - score.starts.get(clip.branch);
      if (Number.isSafeInteger(offset) && offset >= 0) {
        clip.end = offset + (clip.end - clip.start);
        clip.start = offset;
      }
      delete clip.link;
    }
    clip.writes = clip.writes.filter(w => w.mode !== 'drive' || !states.has(w.driver));
  }
  for (const b of project.branches) {
    if (states.has(b.condition?.source)) delete b.condition;
    if (!waits.has(b.after)) continue;
    const delay = score.starts.get(b.id) - (b.parent ? score.starts.get(b.parent) : 0);
    if (Number.isSafeInteger(delay) && delay >= 0) b.delay = delay;
    b.after = '';
  }
  project.variables = project.variables.filter(v => !removed.has(v.owner));
  project.clips = project.clips.filter(c => !removed.has(c.id));
  project.assets = project.assets.filter(a => !assetIds.has(a.id));
}
