const targets = {
  mojmap: {
    label: 'Mojmap', vec3Type: 'Vec3', vec3Import: 'net.minecraft.world.phys.Vec3',
    worldType: 'Level', worldImport: 'net.minecraft.world.level.Level',
    clientWorld: 'net.minecraft.client.multiplayer.ClientLevel', serverWorld: 'net.minecraft.server.level.ServerLevel',
    isClient: 'isClientSide', lengthSquaredMethod: 'lengthSqr', multiplyMethod: 'scale'
  },
  yarn: {
    label: 'Yarn', vec3Type: 'Vec3d', vec3Import: 'net.minecraft.util.math.Vec3d',
    worldType: 'World', worldImport: 'net.minecraft.world.World',
    clientWorld: 'net.minecraft.client.world.ClientWorld', serverWorld: 'net.minecraft.server.world.ServerWorld',
    isClient: 'isClient', lengthSquaredMethod: 'lengthSquared', multiplyMethod: 'multiply'
  }
} as const;

// 旧工程未保存映射时沿用原来的 Mojmap 导出行为。
export function kotlinMapping(value: unknown = 'mojmap') {
  if (value === 'yarn' || value === 'mojmap') return targets[value];
  throw new Error(`不支持的 Kotlin 映射：${value}。请选择 Yarn 或 Mojmap。`);
}

export function kotlinMappingMismatch(target: unknown, source: unknown, sourceName: string) {
  const expected = kotlinMapping(target).label;
  const actual = kotlinMapping(source).label;
  return expected === actual ? '' : `素材「${sourceName}」使用 ${actual}，当前导出使用 ${expected}。请统一映射后重新导出相关项目。`;
}
