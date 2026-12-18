import type { Direction, Element, MinecraftModelOptions, Vec3 } from './models.ts';

const directions: Direction[] = ['down', 'up', 'north', 'south', 'west', 'east'];
type Rect = [number, number, number, number];

// ModelPart.Cube's atlas layout, expressed in block-model UV units.
function atlasBox(from: Vec3, to: Vec3, texture: string, u: number, v: number, atlas = 64): Element {
  const [w, h, d] = to.map((value, axis) => value - from[axis]);
  const rects: Record<Direction, Rect> = {
    west: [u, v + d, u + d, v + d + h],
    north: [u + d, v + d, u + d + w, v + d + h],
    east: [u + d + w, v + d, u + d * 2 + w, v + d + h],
    south: [u + d * 2 + w, v + d, u + d * 2 + w * 2, v + d + h],
    up: [u + d, v, u + d + w, v + d],
    down: [u + d + w, v + d, u + d + w * 2, v],
  };
  return {
    from, to, faces: Object.fromEntries(directions.map(direction => [direction, {
      texture, uv: rects[direction].map(value => value * 16 / atlas) as Rect,
    }])),
  };
}

const yaw = { north: 0, east: 90, south: 180, west: 270 };

export function specialGeometry(identifier: string, options: MinecraftModelOptions, state: Record<string, string>) {
  if (!identifier.startsWith('minecraft:')) return null;
  const id = identifier.slice('minecraft:'.length);
  const facing = state.facing as keyof typeof yaw;
  const rotation = yaw[facing] ?? 0;
  const context = options.displayContext ?? 'fixed';
  if (id === 'shield' && options.kind === 'item') {
    const texture = 'minecraft:entity/shield_base_nopattern';
    return { elements: [atlasBox([2, -3, 5], [14, 19, 6], texture, 0, 0), atlasBox([7, 5, 6], [9, 11, 12], texture, 26, 0)], y: 0 };
  }
  if (id === 'trident' && options.kind === 'item' && context !== 'gui' && context !== 'ground' && context !== 'fixed') {
    const texture = 'minecraft:entity/trident';
    return { elements: [
      atlasBox([7.5, -7, 7.5], [8.5, 18, 8.5], texture, 0, 6, 32),
      atlasBox([6.5, 17, 7.5], [9.5, 19, 8.5], texture, 4, 0, 32),
      atlasBox([5.5, 18, 7.5], [6.5, 22, 8.5], texture, 4, 3, 32),
      atlasBox([7.5, 18, 7.5], [8.5, 23, 8.5], texture, 0, 0, 32),
      atlasBox([9.5, 18, 7.5], [10.5, 22, 8.5], texture, 4, 3, 32),
    ], y: 0 };
  }
  if (['chest', 'trapped_chest', 'ender_chest'].includes(id)) {
    if (state.type && state.type !== 'single') throw new Error(`${identifier} 双箱需要相邻方块的资源上下文`);
    const type = id === 'ender_chest' ? 'ender' : id === 'trapped_chest' ? 'trapped' : 'normal';
    const texture = `minecraft:entity/chest/${type}`;
    return { elements: [
      atlasBox([1, 0, 1], [15, 10, 15], texture, 0, 19), atlasBox([1, 10, 1], [15, 15, 15], texture, 0, 0),
      atlasBox([7, 7, 0], [9, 11, 1], texture, 0, 0),
    ], y: rotation };
  }
  if (id.endsWith('_bed')) {
    const texture = `minecraft:entity/bed/${id.slice(0, -4)}`;
    const head = state.part !== 'foot';
    const cloth = atlasBox([0, 9, 0], [16, 25, 6], texture, 0, head ? 0 : 22);
    cloth.rotation = { origin: [8, 9, 0], axis: 'x', angle: 90 };
    const z = head ? 0 : 13;
    const legs = [atlasBox([0, 0, z], [3, 3, z + 3], texture, 50, 0), atlasBox([13, 0, z], [16, 3, z + 3], texture, 50, 6)];
    return { elements: [cloth, ...legs], y: rotation };
  }
  if (/^(?:[a-z_]+_)?(?:wall_)?banner$/.test(id)) {
    const texture = 'minecraft:entity/banner_base';
    const wall = id.endsWith('_wall_banner');
    const pole = atlasBox([7, 0, 7], [9, 29, 9], texture, 44, 0);
    const bar = atlasBox([-2, 27, 7], [18, 29, 9], texture, 0, 42);
    const cloth = atlasBox([-2, -13, 7], [18, 27, 8], texture, 0, 0);
    return { elements: wall ? [bar, cloth] : [pole, bar, cloth], y: wall ? rotation : Number(state.rotation ?? 0) * 22.5,
      tint: bannerColors[id.replace(/_(?:wall_)?banner$/, '')] ?? 0xffffff };
  }
  if (options.kind === 'block' && (id === 'water' || id === 'lava')) {
    const level = Number(state.level ?? 0);
    const height = (8 - level % 8) / 9 * 16;
    const fluid = `minecraft:block/${id}`;
    const faces = Object.fromEntries(directions.map(direction => [direction, {
      texture: `${fluid}_${direction === 'up' || direction === 'down' ? 'still' : 'flow'}`, tintindex: id === 'water' ? 0 : undefined,
    }]));
    return { elements: [{ from: [0, 0, 0], to: [16, height, 16], faces } as Element], y: 0,
      tint: id === 'water' ? 0x3f76e4 : 0xffffff, blend: id === 'water' };
  }
  return null;
}

const bannerColors: Record<string, number> = {
  white: 0xf9fffe, orange: 0xf9801d, magenta: 0xc74ebd, light_blue: 0x3ab3da, yellow: 0xfed83d,
  lime: 0x80c71f, pink: 0xf38baa, gray: 0x474f52, light_gray: 0x9d9d97, cyan: 0x169c9c,
  purple: 0x8932b8, blue: 0x3c44aa, brown: 0x835432, green: 0x5e7c16, red: 0xb02e26, black: 0x1d1d21,
};
