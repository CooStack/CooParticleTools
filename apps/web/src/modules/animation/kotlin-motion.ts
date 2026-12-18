import { encodeDisplayFrame } from '../display/kotlin.ts';
import { sampleSpaces, type SpaceEntry } from './space.ts';
import type { Vec3 } from '../display/scene.ts';

type Entry = SpaceEntry & {
  clip: { branch: string };
  source: { mapping?: string; sharedGpuSpace?: { enabled: boolean }; emitters?: { enabled?: boolean; displayEmission?: { enabled?: boolean } }[] };
};

interface Track {
  positions: string[];
  frames: string[];
}

export function emitsDisplays(entry: Entry) {
  return entry.asset.type === 'generator' && entry.source.emitters?.some(item => item.enabled !== false && item.displayEmission?.enabled);
}

// 分页生成，避免长动画令 JVM 的单个初始化方法超过 64 KiB。
function kotlinTable(name: string, type: string, values: string[]) {
  if (values.every(value => value === values[0])) {
    return { lines: [`    private val ${name}: ${type} = ${values[0]}`], lookup: name };
  }
  const pageSize = 256;
  const lines: string[] = [];
  const pages: string[] = [];
  for (let i = 0; i < values.length; i += pageSize) {
    const page = `${name}Page${pages.length}`;
    pages.push(`${page}()`);
    lines.push(`    private fun ${page}() = arrayOf<${type}>(`,
      ...values.slice(i, i + pageSize).map(value => `        ${value},`), '    )');
  }
  lines.push(`    private val ${name} = arrayOf(${pages.join(', ')})`);
  return { lines, lookup: `${name}[age / ${pageSize}][age % ${pageSize}]` };
}

export function exportMotion(entries: Entry[], lineage: Map<string, {id: string}[]>, server: boolean, vec: string, coords: (v: Vec3) => string) {
  const tracks = new Map<Entry, Track>();
  const fail = (entry: Entry, reason: string): never => {
    throw new Error(`${entry.clip.name} [${entry.clip.id.slice(0, 8)}]：${reason}`);
  };
  for (const entry of entries) {
    if (!entry.life) continue;
    const { clip, asset } = entry;
    const display = asset.type === 'display';
    if (emitsDisplays(entry)) {
      if (server) fail(entry, '服务端无法回收客户端已发射的展示实体，请切换到客户端播放');
      if (!Number.isFinite(entry.life)) fail(entry, '发射展示实体需要指定停止时间，以便中断时回收');
    }
    if ((display && entry.source.mapping !== 'mojmap') || (vec === 'Vec3d' && (display || emitsDisplays(entry)))) {
      fail(entry, '展示素材仅支持 Minecraft 1.21.1 Mojmap，请将素材和动画都切换为 Mojmap');
    }
    if (clip.followParticles && asset.type === 'generator' && !entry.source.sharedGpuSpace?.enabled) {
      fail(entry, '已发射粒子跟随需要启用共享 GPU 空间');
    }
    if (!display && !clip.bindings?.length && !clip.orbit) continue;
    if (!Number.isFinite(entry.life)) fail(entry, '导出展示或空间动画需要指定结束时间，请启用自动停止或设置寿命');
    const bindings = [...(clip.bindings ?? []), ...Object.values(clip.members ?? {}).flatMap(member => member.bindings ?? [])];
    for (const binding of bindings) {
      if (!binding.target) continue;
      const target = entries.find(other => other.clip.id === binding.target);
      if (!target) return fail(entry, `绑定目标 ${binding.target} 不存在`);
      const own = lineage.get(clip.branch) ?? [];
      if (lineage.get(target.clip.branch)?.some(gate => !own.includes(gate))) {
        fail(entry, `目标 ${target.clip.name} 由独立分支条件控制，无法预先确定绑定姿态`);
      }
    }
    tracks.set(entry, { positions: [], frames: [] });
  }

  // 只遍历有运动的时间段。所有同时活动的实例共享一次空间求值。
  let tick = Infinity;
  for (const entry of tracks.keys()) tick = Math.min(tick, entry.start);
  while (Number.isFinite(tick)) {
    const spaces = sampleSpaces(entries, tick);
    let next = Infinity;
    for (const [entry, track] of tracks) {
      const age = tick - entry.start;
      if (age < 0) { next = Math.min(next, entry.start); continue; }
      if (age >= entry.life) continue;
      if (age + 1 < entry.life) next = tick + 1;
      const space = spaces.get(entry.clip.id);
      if (space && !Object.values(space.position).every(Number.isFinite)) fail(entry, `第 ${tick} tick 的位置无效`);
      if (space && (entry.asset.type === 'composition' || entry.clip.followParticles)) {
        const rotated = space.matrix.slice(0, 12).some((value, i) => Math.abs(value - (i % 5 === 0 ? 1 : 0)) > 1e-7);
        if (rotated) fail(entry, '当前粒子接口仅支持整体平移，请关闭旋转、缩放继承和环绕朝向');
      }
      track.positions.push(space ? coords(space.position) : 'null');
      if (entry.asset.type !== 'display') continue;
      try {
        if (space && !space.nodes) throw new Error('缺少展示节点');
        track.frames.push(space?.nodes ? JSON.stringify(encodeDisplayFrame(space.nodes, space.position)) : '""');
      } catch (error) {
        fail(entry, `第 ${tick} tick 无法导出：${error instanceof Error ? error.message : error}`);
      }
    }
    tick = next;
  }
  return entries.map((entry, i) => {
    const track = tracks.get(entry);
    if (!track) return null;
    const positions = kotlinTable(`positions${i}`, `${vec}?`, track.positions);
    const frames = track.frames.length ? kotlinTable(`frames${i}`, 'String', track.frames) : null;
    return { lines: [...positions.lines, ...(frames?.lines ?? [])], position: positions.lookup, frame: frames?.lookup };
  });
}
