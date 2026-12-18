export function editorWorkspaceProjectPath() {
  return typeof window !== 'undefined' ? window.frameElement?.dataset.projectFilePath || '' : '';
}

export async function tryExportWorkspaceKotlin(filePath, generate) {
  if (!filePath || typeof window === 'undefined') return null;
  const shell = window.cooParticlesShell || window.parent?.cooParticlesShell;
  if (!shell?.getWorkspaceExportTarget) return null;
  const lookup = await shell.getWorkspaceExportTarget(filePath);
  if (!lookup?.ok) throw new Error(lookup?.message || '无法定位 Kotlin 导出目标。');
  if (!lookup.target) return null;
  const result = await shell.exportWorkspaceKotlin(filePath, await generate(lookup.target));
  if (!result?.ok) throw new Error(result?.message || 'Kotlin 导出失败。');
  return result;
}

export async function workspaceEmitterKotlin(payload, target, shell, root) {
  let emitters = payload.emitters;
  // 快照供预览；工作区编译真正引用的是已保存的展示类，映射以该工程为准。
  if (root && emitters?.some(card => card.enabled !== false && card.displayEmission?.enabled && card.displayEmission.asset?.path)) {
    const { assetCatalog, readAsset } = await import('../../modules/animation/assets.js');
    const catalog = await assetCatalog(shell, null, root);
    const sources = new Map();
    emitters = await Promise.all(emitters.map(async card => {
      const display = card.displayEmission;
      const ref = display?.asset?.path;
      if (card.enabled === false || !display?.enabled || !ref) return card;
      const item = catalog.find(asset => asset.key === ref && asset.type === 'display');
      if (!item) throw new Error(`${card.name}：展示素材引用失效（${ref}），请重新选择素材。`);
      if (!sources.has(ref)) sources.set(ref, readAsset(item, shell, null));
      const { payload: project } = await sources.get(ref);
      return { ...card, displayEmission: { ...display, asset: { path: ref, className: item.name, packageName: item.packageName, project } } };
    }));
  }
  const { generateEmitterKotlin } = await import('../../modules/generator/codegen.js');
  return generateEmitterKotlin({ ...payload, emitters, kotlin: { ...payload.kotlin, className: target.name, packageName: target.packageName } });
}

export function pointsWorkspaceKotlin(target, parts) {
  const body = [...parts.localDeclarations, parts.expression].join('\n\n');
  return [
    `package ${target.packageName}`,
    '',
    'import cn.coostack.cooparticlesapi.utils.NoiseMode',
    'import cn.coostack.cooparticlesapi.utils.RelativeLocation',
    'import cn.coostack.cooparticlesapi.utils.builder.PointsBuilder',
    'import kotlin.math.*',
    '',
    ...parts.constants.flatMap((declaration) => [declaration, '']),
    ...parts.declarations.flatMap((declaration) => [declaration, '']),
    `fun ${target.name}() = run {`,
    ...body.split('\n').map((line) => line ? `    ${line}` : ''),
    '}',
    ''
  ].join('\n');
}
