interface KotlinParts {
  constants: string[];
  declarations: string[];
  localDeclarations: string[];
  expression: string;
}

export function pointsWorkspaceKotlin(target: { packageName: string; name: string }, parts: KotlinParts) {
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
