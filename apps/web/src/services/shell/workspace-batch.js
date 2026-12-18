import { parseProjectText } from '../../modules/projects/project-types.js';
import { modulePackageTrees } from '../../modules/projects/particle-project-tree.js';

export function workspaceProjectFiles(modules, target) {
  function filesOf(tree) {
    const inside = !target || tree.packageName === target.packageName || tree.packageName.startsWith(`${target.packageName}.`);
    if (!inside && !target.packageName.startsWith(`${tree.packageName}.`)) return [];
    return [...(inside ? tree.files : []), ...tree.folders.flatMap(filesOf)];
  }
  return modules.flatMap((module) => !target || module.path === target.modulePath ? modulePackageTrees(module).flatMap(filesOf) : []);
}

async function generateKotlin(type, payload, target, shell, root) {
  switch (type) {
    case 'display': {
      const { generateDisplayKotlin } = await import('../../modules/display/kotlin.ts');
      return generateDisplayKotlin({ ...payload, projectName: target.name, packageName: target.packageName });
    }
    case 'animation': {
      const { assetCatalog, resolveAssets } = await import('../../modules/animation/assets.js');
      const { animationKotlin } = await import('../../modules/animation/kotlin.js');
      const catalog = await assetCatalog(shell, null, root);
      const { sources, errors } = await resolveAssets(payload, catalog, shell, null);
      if (errors.length) throw new Error(errors.join('\n'));
      return animationKotlin(payload, sources, target);
    }
    case 'generator': {
      const { generateEmitterKotlin } = await import('../../modules/generator/codegen.js');
      return generateEmitterKotlin({ ...payload, kotlin: { ...payload.kotlin, className: target.name, packageName: target.packageName } });
    }
    case 'composition': {
      const { generateCompositionWorkspaceKotlin } = await import('../../modules/composition/editor/main.ts');
      return generateCompositionWorkspaceKotlin(payload, target);
    }
    case 'pointsbuilder': {
      const { generatePointsWorkspaceKotlin } = await import('../../modules/pointsbuilder/editor/workspace-codegen.ts');
      return generatePointsWorkspaceKotlin(payload, target);
    }
    default:
      throw new Error('该项目类型不支持工作区导出。');
  }
}

export async function exportWorkspaceBatch(files, shell, { confirmOverwrite, generate = generateKotlin }) {
  const summary = { written: 0, skipped: 0, failures: [], stopped: false };
  let overwriteAll = false;
  for (const { filePath, name } of files) {
    try {
      const file = await shell.readTextFile(filePath, { addToRecent: false });
      if (!file?.ok) throw new Error(file?.message || '无法读取项目。');
      const lookup = await shell.getWorkspaceExportTarget(filePath);
      if (!lookup?.ok || !lookup.target) throw new Error(lookup?.message || '找不到 Kotlin 导出位置。');
      const { type, payload } = parseProjectText(file.text, filePath);
      const text = await generate(type, payload, lookup.target, shell, file.workspaceRoot);
      let result = await shell.exportWorkspaceKotlin(filePath, text, { overwrite: overwriteAll });
      if (result?.conflict) {
        const choice = await confirmOverwrite(lookup.target.filePath);
        if (choice === 'skip') {
          summary.skipped++;
          continue;
        }
        if (choice !== 'once' && choice !== 'all') {
          summary.stopped = true;
          break;
        }
        overwriteAll = choice === 'all';
        result = await shell.exportWorkspaceKotlin(filePath, text, { overwrite: true });
      }
      if (!result?.ok) throw new Error(result?.message || 'Kotlin 导出失败。');
      summary.written++;
    } catch (error) {
      summary.failures.push(`${name}：${error?.message || String(error)}`);
    }
  }
  return summary;
}
