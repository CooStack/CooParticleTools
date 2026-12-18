import type { Direction, Element, MinecraftModelOptions, Vec3 } from './models.ts';

const directions: Direction[] = ['down', 'up', 'north', 'south', 'west', 'east'];
type Rect = [number, number, number, number];

// ModelPart.Cube's atlas layout, expressed in block-model UV units.
function atlasBox(from: Vec3, to: Vec3, texture: string, u: number, v: number, width = 64, height = width): Element {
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
      texture, uv: rects[direction].map((value, index) => value * 16 / (index % 2 ? height : width)) as Rect,
    }])),
  };
}

const yaw = { north: 0, east: 90, south: 180, west: 270 };
const headTextures: Record<string, [string, number, number]> = {
  skeleton_skull: ['skeleton/skeleton', 64, 32], wither_skeleton_skull: ['skeleton/wither_skeleton', 64, 32],
  zombie_head: ['zombie/zombie', 64, 64], creeper_head: ['creeper/creeper', 64, 32],
  player_head: ['player/wide/steve', 64, 64], piglin_head: ['piglin/piglin', 64, 64], dragon_head: ['enderdragon/dragon', 256, 256],
};

function signGeometry(id: string, state: Record<string, string>) {
  const wood = id.replace(/(?:_wall)?(?:_hanging)?_sign$/, '');
  const wall = id.includes('_wall_');
  const hanging = id.endsWith('_hanging_sign');
  const texture = `minecraft:entity/signs/${hanging ? 'hanging/' : ''}${wood}`;
  const box = (from: Vec3, to: Vec3, u: number, v: number) => atlasBox(from, to, texture, u, v, 64, 32);
  if (!hanging) {
    const board = box([0, 10, 7.33], [16, 18, 8.67], 0, 0);
    board.faces = atlasBox([-12, -14, -1], [12, -2, 1], texture, 0, 0, 64, 32).faces;
    const post = box([7.33, .67, 7.33], [8.67, 10, 8.67], 0, 14);
    post.faces = atlasBox([-1, -2, -1], [1, 12, 1], texture, 0, 14, 64, 32).faces;
    if (wall) { board.from[2] = 14; board.to[2] = 15.33; }
    return wall ? [board] : [board, post];
  }
  const board = box([1, 0, 7], [15, 10, 9], 0, 12);
  if (wall) return [board, box([0, 14, 6], [16, 16, 10], 0, 0)];
  if (state.attached === 'true') {
    const attachment = box([2, 10, 8], [14, 16, 8], 14, 6);
    return [board, attachment];
  }
  const chains = [3, 13].flatMap(center => [-45, 45].map((angle, index) => {
    const chain = box([center - 1.5, 10, 8], [center + 1.5, 16, 8], index * 6, 6);
    chain.rotation = { origin: [center, 10, 8], axis: 'y', angle };
    return chain;
  }));
  return [board, ...chains];
}

function skullGeometry(id: string, wall: boolean) {
  const [name, width, height] = headTextures[id];
  const texture = `minecraft:entity/${name}`;
  const box = (from: Vec3, to: Vec3, u: number, v: number) => {
    if (wall) { from[1] += 4; to[1] += 4; from[2] += 4; to[2] += 4; }
    return atlasBox(from, to, texture, u, v, width, height);
  };
  if (id === 'dragon_head') return [
    box([0, 0, 0], [16, 16, 16], 112, 30), box([2, 5, -15], [14, 10, 1], 176, 44),
    box([2, 1, -15], [14, 5, 1], 176, 65), box([2, 16, 10], [4, 20, 16], 0, 0), box([12, 16, 10], [14, 20, 16], 0, 0),
  ];
  if (id === 'piglin_head') return [
    box([3, 0, 4], [13, 8, 12], 0, 0), box([6, 1, 2], [10, 5, 3], 31, 1),
    box([2, 3, 4], [3, 8, 8], 39, 20), box([13, 3, 4], [14, 8, 8], 51, 20),
  ];
  const head = box([4, 0, 4], [12, 8, 12], 0, 0);
  return id === 'player_head' ? [head, box([3.76, -.24, 3.76], [12.24, 8.24, 12.24], 32, 0)] : [head];
}

export function specialGeometry(identifier: string, options: MinecraftModelOptions, state: Record<string, string>) {
  if (!identifier.startsWith('minecraft:')) return null;
  const id = identifier.slice('minecraft:'.length);
  const facing = state.facing as keyof typeof yaw;
  const rotation = yaw[facing] ?? 0;
  const context = options.displayContext ?? 'fixed';
  if (id.endsWith('_sign') && options.kind === 'block') {
    return { elements: signGeometry(id, state), y: state.facing ? rotation : Number(state.rotation ?? 0) * 22.5 };
  }
  const skull = id.replace(/_wall_(skull|head)$/, '_$1');
  if (headTextures[skull]) {
    return { elements: skullGeometry(skull, id !== skull), y: state.facing ? rotation : Number(state.rotation ?? 0) * 22.5 };
  }
  if (id.endsWith('shulker_box')) {
    const variant = id === 'shulker_box' ? '' : '_' + id.slice(0, -'_shulker_box'.length);
    const texture = `minecraft:entity/shulker/shulker${variant}`;
    const [x, y] = ({ up: [0, 0], down: [180, 0], north: [90, 0], east: [90, 90], south: [90, 180], west: [90, 270] })[state.facing] ?? [0, 0];
    return { elements: [atlasBox([0, 4, 0], [16, 16, 16], texture, 0, 0), atlasBox([0, 0, 0], [16, 8, 16], texture, 0, 28)], x, y };
  }
  if (id === 'conduit') {
    const texture = 'minecraft:entity/conduit/base';
    return { elements: [atlasBox([5, 5, 5], [11, 11, 11], texture, 0, 0, 32, 16)], y: 0 };
  }
  if (id === 'decorated_pot') {
    const base = 'minecraft:entity/decorated_pot/decorated_pot_base';
    const side = 'minecraft:entity/decorated_pot/decorated_pot_side';
    const body: Element = {
      from: [1, 0, 1], to: [15, 16, 15], faces: {
        north: { texture: side, uv: [0, 0, 14, 16] }, south: { texture: side, uv: [0, 0, 14, 16] },
        east: { texture: side, uv: [0, 0, 14, 16] }, west: { texture: side, uv: [0, 0, 14, 16] },
        up: { texture: base, uv: [0, 6.5, 7, 13.5] }, down: { texture: base, uv: [0, 13.5, 7, 6.5] },
      },
    };
    const neck = atlasBox([5, 16, 5], [11, 20, 11], base, 0, 0, 32);
    return { elements: [body, neck], y: rotation };
  }
  if (id === 'end_portal' || id === 'end_gateway') {
    const texture = 'minecraft:entity/end_portal';
    const plane: Element = {
      from: [0, 12, 0], to: [16, 12, 16], shade: false,
      faces: { up: { texture }, down: { texture } },
    };
    if (id === 'end_portal') return { elements: [plane], y: 0, notes: '传送面采用静态纹理预览，原版景深动画需要世界视角' };
    const gateway: Element = { ...plane, from: [0, 0, 0], to: [16, 16, 16],
      faces: Object.fromEntries(directions.map(direction => [direction, { texture }])) };
    return { elements: [gateway], y: 0, notes: '折跃门采用静态纹理预览，光柱需要世界时间和环境' };
  }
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
    const type = id === 'ender_chest' ? 'ender' : id === 'trapped_chest' ? 'trapped' : 'normal';
    const half = state.type === 'left' || state.type === 'right' ? state.type : '';
    const texture = `minecraft:entity/chest/${type}${half ? `_${half}` : ''}`;
    const start = half === 'right' ? 0 : 1;
    const end = half === 'left' ? 16 : 15;
    const lockStart = half === 'left' ? 15 : half === 'right' ? 0 : 7;
    const lockEnd = lockStart + (half ? 1 : 2);
    const bottom = atlasBox([start, 0, 1], [end, 10, 15], texture, 0, 19);
    const lid = atlasBox([start, 10, 1], [end, 15, 15], texture, 0, 0);
    if (half) {
      const seam = half === 'left' ? 'east' : 'west';
      delete bottom.faces[seam];
      delete lid.faces[seam];
    }
    return { elements: [bottom, lid, atlasBox([lockStart, 7, 0], [lockEnd, 11, 1], texture, 0, 0)], y: rotation };
  }
  if (id.endsWith('_bed')) {
    const texture = `minecraft:entity/bed/${id.slice(0, -4)}`;
    const head = state.part !== 'foot';
    const cloth = atlasBox([0, 9, 0], [16, 25, 6], texture, 0, head ? 0 : 22);
    cloth.rotation = { origin: [8, 9, 0], axis: 'x', angle: 90 };
    const z = head ? 0 : 13;
    const legs = [atlasBox([0, 0, z], [3, 3, z + 3], texture, 50, head ? 6 : 0),
      atlasBox([13, 0, z], [16, 3, z + 3], texture, 50, head ? 18 : 12)];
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
