import { parseProjectText } from '../../modules/projects/project-types.js';

export function workspaceProjectFiles(modules) {
  function filesOf(tree) {
    return tree ? [...tree.files, ...tree.folders.flatMap(filesOf)] : [];
  }
  return modules.flatMap((module) => filesOf(module.tree));
}

async function generateKotlin(type, payload, target) {
  switch (type) {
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

export async function exportWorkspaceBatch(files, shell, generate = generateKotlin) {
  const summary = { written: 0, skipped: 0, failures: [], stopped: false };
  let overwriteAll = false;
  for (const { filePath, name } of files) {
    try {
      const file = await shell.readTextFile(filePath, { addToRecent: false });
      if (!file?.ok) throw new Error(file?.message || '无法读取项目。');
      const lookup = await shell.getWorkspaceExportTarget(filePath);
      if (!lookup?.ok || !lookup.target) throw new Error(lookup?.message || '找不到 Kotlin 导出位置。');
      const { type, payload } = parseProjectText(file.text, filePath);
      const text = await generate(type, payload, lookup.target);
      let result = await shell.exportWorkspaceKotlin(filePath, text, { overwrite: overwriteAll });
      if (result?.conflict) {
        const answer = await shell.confirmWorkspaceOverwrite(filePath);
        if (!answer?.ok) throw new Error(answer?.message || '无法确认覆盖。');
        if (answer.choice === 'skip') {
          summary.skipped++;
          continue;
        }
        if (answer.choice !== 'once' && answer.choice !== 'all') {
          summary.stopped = true;
          break;
        }
        overwriteAll = answer.choice === 'all';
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
