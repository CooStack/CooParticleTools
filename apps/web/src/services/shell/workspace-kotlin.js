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
