import * as THREE from 'three';
import { loadMinecraftModel, readResourceJSON, resolveTexture, type BakedPart, type Direction, type Element, type MinecraftModelOptions } from './models.ts';
import { getMinecraftSource, resourcePath, type MinecraftSource } from './resources.ts';
import { specialGeometry } from './special.ts';
import { externalItemSource, type ExternalItem } from './external-item.ts';

const units = 16;
const faces: Direction[] = ['down', 'up', 'north', 'south', 'west', 'east'];
const basis: Record<Direction, [THREE.Vector3Tuple, THREE.Vector3Tuple]> = {
  down: [[1, 0, 0], [0, 0, 1]], up: [[1, 0, 0], [0, 0, -1]],
  north: [[-1, 0, 0], [0, 1, 0]], south: [[1, 0, 0], [0, 1, 0]],
  west: [[0, 0, 1], [0, 1, 0]], east: [[0, 0, -1], [0, 1, 0]],
};
type Point = THREE.Vector3Tuple;
type UV = [number, number, number, number];
type TextureAlpha = { opaque: boolean; cutout: boolean; blended: boolean };
type Surface = { positions: number[]; uv: number[]; map: THREE.Texture; tint: number; alpha: TextureAlpha; unlit: boolean };
export type GridBlend = { near: THREE.Plane; far: THREE.Plane; farOrder: number };

const nonzeroAlpha = .5 / 255;
const opaqueAlpha = 254.5 / 255;

function quad(surface: Surface, vertices: THREE.Vector3[], uv: number[][]) {
  for (const index of [0, 1, 2, 0, 2, 3]) {
    surface.positions.push(...vertices[index].toArray());
    surface.uv.push(...uv[index]);
  }
}

function faceUV(direction: Direction, { from: [x, y, z], to: [X, Y, Z] }: Element): UV {
  switch (direction) {
    case 'down': return [x, units - Z, X, units - z];
    case 'up': return [x, z, X, Z];
    case 'north': return [units - X, units - Y, units - x, units - y];
    case 'south': return [x, units - Y, X, units - y];
    case 'west': return [z, units - Y, Z, units - y];
    case 'east': return [units - Z, units - Y, units - z, units - y];
  }
}

function vectors(direction: Direction) {
  const [u, v] = basis[direction].map(axis => new THREE.Vector3(...axis));
  return { u, v, normal: new THREE.Vector3().crossVectors(u, v) };
}

function boxFace(from: Point, to: Point, direction: Direction) {
  const start = new THREE.Vector3(...from);
  const end = new THREE.Vector3(...to);
  const mid = start.clone().add(end).multiplyScalar(.5);
  const radii = end.sub(start).multiplyScalar(.5);
  const { u, v, normal } = vectors(direction);
  mid.add(normal.multiply(radii));
  u.multiply(radii);
  v.multiply(radii);
  return [mid.clone().sub(u).add(v), mid.clone().sub(u).sub(v), mid.clone().add(u).sub(v), mid.clone().add(u).add(v)];
}

function faceCoords(rect: UV, rotation = 0) {
  const [left, top, right, bottom] = rect.map(value => value / units);
  const corners = [[left, 1 - top], [left, 1 - bottom], [right, 1 - bottom], [right, 1 - top]];
  return corners.map((_, index) => corners[(index + rotation / 90 + 4) % 4]);
}

function variantRotation(part: BakedPart) {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(
    -THREE.MathUtils.degToRad(part.x ?? 0), -THREE.MathUtils.degToRad(part.y ?? 0), 0, 'YXZ'
  ));
}

function lockRotation(direction: Direction, rotation: THREE.Quaternion) {
  const { u, normal } = vectors(direction);
  const target = normal.applyQuaternion(rotation);
  const world = faces.map(face => vectors(face)).find(frame => frame.normal.dot(target) > .999);
  if (!world) return 0;
  u.applyQuaternion(rotation);
  return Math.round(Math.atan2(u.dot(world.v), u.dot(world.u)) * 2 / Math.PI) * 90;
}

function elementRotation(vertex: THREE.Vector3, rotation: Element['rotation']) {
  if (!rotation) return vertex;
  const angle = THREE.MathUtils.degToRad(rotation.angle);
  const pivot = new THREE.Vector3(...rotation.origin);
  const axis = new THREE.Vector3();
  axis[rotation.axis] = 1;
  vertex.sub(pivot).applyAxisAngle(axis, angle);
  if (rotation.rescale) {
    const factor = 1 / Math.cos(angle);
    vertex.multiplyScalar(factor);
    vertex[rotation.axis] /= factor;
  }
  return vertex.add(pivot);
}

type Frame = { index: number; time: number };
type Sprite = {
  texture: THREE.Texture; pixels: Uint8ClampedArray<ArrayBuffer>; width: number; height: number;
  columns: number; rows: number; frames: Frame[]; alpha: TextureAlpha;
};
type AnimationMetadata = { animation?: { width?: number; height?: number; frametime?: number; frames?: (number | Frame)[] } };
const decodedTextures = new WeakMap<MinecraftSource, Map<string, Promise<Sprite>>>();

function loadSprite(source: MinecraftSource, id: string): Promise<Sprite> {
  let cache = decodedTextures.get(source);
  if (!cache) decodedTextures.set(source, cache = new Map());
  const previous = cache.get(id);
  if (previous) return previous;
  const decoded = (async () => {
    const path = resourcePath(id, 'textures', 'png');
    // 外部物品可混用工作区纹理，读取后才能确定实际来源的动画元数据。
    const bytes = new Uint8Array(await source.read(path));
    const metadataPath = `${path}.mcmeta`;
    const metadata = source.catalog.animatedTextures.includes(metadataPath)
      ? (await readResourceJSON<AnimationMetadata>(source, metadataPath)).animation : undefined;
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    try {
      const width = metadata ? metadata.width ?? (metadata.height ? bitmap.width : Math.min(bitmap.width, bitmap.height)) : bitmap.width;
      const height = metadata ? metadata.height ?? (metadata.width ? bitmap.height : width) : bitmap.height;
      const columns = bitmap.width / width;
      const rows = bitmap.height / height;
      if (bitmap.width * bitmap.height > 4_194_304 || !Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1) {
        throw new Error(`Minecraft 纹理尺寸或动画帧尺寸无效：${id}`);
      }
      const entries = metadata?.frames ?? Array.from({ length: columns * rows }, (_, index) => index);
      const frames = entries.map(entry => typeof entry === 'number' ? { index: entry, time: metadata?.frametime ?? 1 } : entry);
      if (!frames.length || frames.some(frame => !Number.isInteger(frame.index) || frame.index < 0 || frame.index >= columns * rows
        || !Number.isInteger(frame.time) || frame.time < 1)) throw new Error(`Minecraft 动画帧无效：${id}`);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('无法创建 Minecraft 纹理解码画布');
      context.drawImage(bitmap, 0, 0);
      const pixelsAt = (index: number) => context.getImageData(index % columns * width, Math.floor(index / columns) * height, width, height).data;
      const pixels = pixelsAt(frames[0].index);
      const alpha: TextureAlpha = { opaque: false, cutout: false, blended: false };
      for (const index of new Set(frames.map(frame => frame.index))) {
        const frame = index === frames[0].index ? pixels : pixelsAt(index);
        for (let i = 3; i < frame.length; i += 4) {
          const value = frame[i];
          if (value === 255) alpha.opaque = true;
          else if (value === 0) alpha.cutout = true;
          else alpha.blended = true;
          if (alpha.opaque && alpha.cutout && alpha.blended) break;
        }
        if (alpha.opaque && alpha.cutout && alpha.blended) break;
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      return { texture, pixels, width, height, columns, rows, frames, alpha };
    } finally {
      bitmap.close();
    }
  })();
  cache.set(id, decoded);
  return decoded;
}

function applyAnimationFrame(texture: THREE.Texture, sprite: Sprite, tick: number) {
  const ticks = sprite.frames.reduce((sum, frame) => sum + frame.time, 0);
  let time = ((Math.floor(tick) % ticks) + ticks) % ticks;
  for (const frame of sprite.frames) {
    if (time < frame.time) {
      texture.repeat.set(1 / sprite.columns, 1 / sprite.rows);
      texture.offset.set(frame.index % sprite.columns / sprite.columns, 1 - (Math.floor(frame.index / sprite.columns) + 1) / sprite.rows);
      return;
    }
    time -= frame.time;
  }
}

function sideGeometry(surface: Surface, sprite: Sprite, z: number) {
  const { width, height, pixels } = sprite;
  if (width * height > 65_536) throw new Error('挤出物品纹理的像素过多');
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && pixels[(y * width + x) * 4 + 3] > 0;
  const top = z + .5;
  const bottom = z - .5;
  quad(surface, boxFace([0, 0, bottom], [units, units, top], 'south'), faceCoords([0, 0, units, units]));
  quad(surface, boxFace([0, 0, bottom], [units, units, top], 'north'), faceCoords([units, 0, 0, units]));
  const edges: [Direction, number, number][] = [['up', 0, -1], ['down', 0, 1], ['west', -1, 0], ['east', 1, 0]];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!opaque(x, y)) continue;
      for (const [direction, dx, dy] of edges) {
        if (opaque(x + dx, y + dy)) continue;
        const from: Point = [units * x / width, units * (height - y - 1) / height, bottom];
        const to: Point = [units * (x + 1) / width, units * (height - y) / height, top];
        const colorUV = [(x + .5) / width, 1 - (y + .5) / height];
        quad(surface, boxFace(from, to, direction), Array(4).fill(colorUV));
      }
    }
  }
}

function blockTint(identifier: string, state: Record<string, string>) {
  if (identifier === 'minecraft:redstone_wire') {
    const power = Number(state.power) / 15;
    return new THREE.Color().setRGB(power === 0 ? .3 : power * .6 + .4,
      Math.max(0, power * power * .7 - .5), Math.max(0, power * power * .6 - .7), THREE.SRGBColorSpace).getHex();
  }
  if (identifier === 'minecraft:spruce_leaves') return 0x619961;
  if (identifier === 'minecraft:birch_leaves') return 0x80a755;
  if (identifier === 'minecraft:lily_pad') return 0x208030;
  return /leaves|vine/.test(identifier) ? 0x77ab2f : 0x91bd59;
}

export async function createMinecraftObject(workspaceRoot: string, options: Omit<MinecraftModelOptions, 'displayContext'> & {
  displayContext?: string; externalItem?: ExternalItem;
}, grid?: GridBlend) {
  const source = options.externalItem ? externalItemSource(workspaceRoot, options.id, options.externalItem)
    : await getMinecraftSource(workspaceRoot);
  return createMinecraftObjectFromSource(source, options as MinecraftModelOptions, grid);
}

export async function createMinecraftObjectFromSource(source: MinecraftSource, options: MinecraftModelOptions, grid?: GridBlend) {
  const { parts, state, identifier } = await loadMinecraftModel(source, options);
  const object = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures = new Map<THREE.Texture, THREE.Texture>();
  const animatedTextures = new Map<THREE.Texture, Sprite>();
  let notes = '';
  function dispose() {
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures.values()) texture.dispose();
  }
  try {
    for (const part of parts) {
      const { data } = part;
      const special = specialGeometry(identifier, options, state);
      notes ||= special?.notes ?? '';
      if (!special && (data.builtin === 'entity' || (!data.elements?.length && data.builtin !== 'generated'))) {
        throw new Error(`${identifier} 需要专用 Minecraft 渲染器，当前资源没有可用的静态几何`);
      }
      const surfaces = new Map<string, Surface>();
      const frontLight = data.gui_light === 'front' && options.displayContext === 'gui';
      const surfaceFor = (id: string, sprite: Sprite, tint: number, unlit = false) => {
        const key = `${id}:${tint}:${unlit}`;
        const cached = surfaces.get(key);
        if (cached) return cached;
        let map = textures.get(sprite.texture);
        if (!map) {
          textures.set(sprite.texture, map = sprite.texture.clone());
          applyAnimationFrame(map, sprite, 0);
          if (sprite.frames.length > 1) animatedTextures.set(map, sprite);
        }
        const surface = { positions: [], uv: [], map, tint, alpha: sprite.alpha, unlit: frontLight || unlit };
        surfaces.set(key, surface);
        return surface;
      };
      const variant = variantRotation(special ? { ...part, x: special.x, y: special.y } : part);
      const center = new THREE.Vector3(units / 2, units / 2, units / 2);
      if (!special && data.builtin === 'generated') {
        const layers = Object.keys(data.textures ?? {}).filter(key => /^layer\d+$/.test(key)).sort();
        for (const [index, name] of layers.entries()) {
          const id = resolveTexture(data, `#${name}`);
          const sprite = await loadSprite(source, id);
          const tint = index === 0 && identifier.startsWith('minecraft:leather_') ? options.itemTint ?? 0xa06540 : 0xffffff;
          sideGeometry(surfaceFor(id, sprite, tint), sprite, units / 2 + index * .008);
        }
      } else {
        const baked = await Promise.allSettled((special?.elements ?? data.elements ?? []).flatMap(element => faces.map(async direction => {
          const face = element.faces[direction];
          if (!face) return;
          const id = resolveTexture(data, face.texture);
          const sprite = await loadSprite(source, id);
          const tint = special?.tint ?? (face.tintindex === undefined ? 0xffffff : blockTint(identifier, state));
          const vertices = boxFace(element.from, element.to, direction).map(vertex => elementRotation(vertex, element.rotation)
            .sub(center).applyQuaternion(variant).add(center));
          const rotation = (face.rotation ?? 0) + (part.uvlock ? lockRotation(direction, variant) : 0);
          quad(surfaceFor(id, sprite, tint, element.shade === false), vertices, faceCoords(face.uv ?? faceUV(direction, element), rotation));
        })));
        const failed = baked.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
      }
      const partObject = new THREE.Group();
      for (const { positions, uv, map, tint, alpha, unlit } of surfaces.values()) {
        if (!alpha.opaque && !alpha.blended) continue;
        const geometry = new THREE.BufferGeometry();
        geometries.push(geometry);
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions.map(value => (value - units / 2) / units), 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geometry.computeVertexNormals();
        const Material = unlit ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial;
        const addMesh = (material: THREE.Material, renderOrder = 0) => {
          materials.push(material);
          const mesh = new THREE.Mesh(geometry, material);
          mesh.renderOrder = renderOrder;
          partObject.add(mesh);
        };
        if (alpha.opaque) addMesh(new Material({ map, color: tint, alphaTest: alpha.cutout || alpha.blended ? opaqueAlpha : 0 }));
        if (alpha.blended) {
          const addBlended = (plane?: THREE.Plane, order?: number) => {
            const material = new Material({ map, color: tint, transparent: true, depthWrite: false,
              alphaTest: nonzeroAlpha, clippingPlanes: plane ? [plane] : null });
            if (alpha.opaque) material.onBeforeCompile = shader => {
              shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>',
                `#include <alphatest_fragment>\nif (diffuseColor.a >= ${opaqueAlpha}) discard;`);
            };
            addMesh(material, order);
          };
          if (grid) addBlended(grid.far, grid.farOrder);
          addBlended(grid?.near);
        }
        if (alpha.opaque && options.glint && options.kind === 'item') {
          addMesh(new THREE.MeshBasicMaterial({ map, alphaTest: opaqueAlpha * .26, color: 0xa84cff, opacity: .26,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, depthFunc: THREE.EqualDepth }));
        }
      }
      const context = options.displayContext;
      if (options.kind === 'item' && context) {
        const left = context.endsWith('_lefthand');
        const right = context.replace('_lefthand', '_righthand') as typeof context;
        const pose = data.display?.[context] ?? data.display?.[right];
        if (pose) {
          const [x, y, z] = pose.rotation ?? [0, 0, 0];
          const [a, b, c] = pose.translation ?? [0, 0, 0];
          partObject.position.set((left ? -a : a) / units, b / units, c / units);
          partObject.rotation.set(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(left ? -y : y), THREE.MathUtils.degToRad(left ? -z : z), 'XYZ');
          partObject.scale.set(...pose.scale ?? [1, 1, 1]);
        }
      }
      object.add(partObject);
    }
    return {
      object, dispose, notes, animated: animatedTextures.size > 0,
      setTick(tick: number) { for (const [map, sprite] of animatedTextures) applyAnimationFrame(map, sprite, tick); }
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
