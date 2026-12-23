import { getMinecraftSource, resourcePath, type MinecraftSource } from './resources.ts';
import type { ResolvedModel } from './models.ts';

/** 每件物品独立的虚拟资源目录。JSON 为 UTF-8 文本，PNG 为 Base64。 */
export interface ExternalItem {
  name: string;
  files: Record<string, string>;
}

export function externalModelPath(id: string) {
  return resourcePath(id.replace(':', ':item/'), 'models', 'json');
}

export function validateExternalItems(items: Record<string, ExternalItem>) {
  if (!items || typeof items !== 'object' || Array.isArray(items)) throw new Error('外部物品列表无效');
  for (const [id, item] of Object.entries(items)) {
    if (!/^cpd_external:[a-z0-9_-]+$/.test(id) || !item || typeof item.name !== 'string' || !item.name.trim()
      || !item.files || !Object.hasOwn(item.files, externalModelPath(id))) throw new Error(`外部物品缺少名称或入口模型：${id}`);
    for (const [path, content] of Object.entries(item.files)) {
      if (!/^assets\/[a-z0-9_.-]+\/(?:models\/[a-z0-9_./-]+\.json|textures\/[a-z0-9_./-]+\.png(?:\.mcmeta)?)$/.test(path)
        || path.split('/').some(part => !part || part === '.' || part === '..') || typeof content !== 'string' || !content) {
        throw new Error(`${item.name} 的外部资源无效：${path}`);
      }
    }
  }
}

function tuple(value: unknown, length: number) {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite);
}

function checkModel(text: string, path: string) {
  const model: ResolvedModel = JSON.parse(text);
  if (!model || typeof model !== 'object' || Array.isArray(model) || model.builtin !== undefined
    || (model.parent !== undefined && typeof model.parent !== 'string')
    || (model.textures !== undefined && (!model.textures || typeof model.textures !== 'object'
      || Array.isArray(model.textures) || Object.values(model.textures).some(value => typeof value !== 'string')))) {
    throw new Error(`Java 版模型格式无效：${path}`);
  }
  for (const pose of Object.values(model.display ?? {})) {
    if (!pose || typeof pose !== 'object' || [pose.rotation, pose.translation, pose.scale].some(v => v !== undefined && !tuple(v, 3))) {
      throw new Error(`模型显示变换无效：${path}`);
    }
  }
  if (model.elements === undefined) return;
  if (!Array.isArray(model.elements) || model.elements.length > 8192) throw new Error(`模型元素无效或超过 8192 个：${path}`);
  for (const element of model.elements) {
    const rotation = element?.rotation;
    if (!element || !tuple(element.from, 3) || !tuple(element.to, 3) || !element.faces
      || (rotation && (!tuple(rotation.origin, 3) || !['x', 'y', 'z'].includes(rotation.axis) || !Number.isFinite(rotation.angle)))) {
      throw new Error(`模型元素坐标或旋转无效：${path}`);
    }
    for (const [side, face] of Object.entries(element.faces)) {
      if (!['up', 'down', 'north', 'south', 'east', 'west'].includes(side) || !face || typeof face.texture !== 'string'
        || (face.uv !== undefined && !tuple(face.uv, 4)) || ![0, 90, 180, 270].includes(face.rotation ?? 0)) {
        throw new Error(`模型面或 UV 无效：${path} · ${side}`);
      }
    }
  }
}

function pngBytes(content: string, path: string) {
  const binary = atob(content);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  if (bytes.length < 24 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a
    || view.getUint32(12) !== 0x49484452 || view.getUint32(16) * view.getUint32(20) > 4_194_304) {
    throw new Error(`PNG 无效或超过 4194304 像素：${path}`);
  }
  return bytes;
}

/** 只在导入预检时按需收集外部依赖；工作区原版资源始终按引用读取。 */
export function externalItemSource(root: string, id: string, item: ExternalItem,
  collect?: (path: string) => Promise<string | undefined>): MinecraftSource {
  const animatedTextures = Object.keys(item.files).filter(path => path.endsWith('.png.mcmeta'));
  return {
    catalog: { revision: id, locale: 'zh_cn', resources: [{ id, name: item.name, label: item.name, kind: 'item' }], animatedTextures },
    async read(path) {
      const content = item.files[path] ?? await collect?.(path);
      if (content !== undefined) {
        if (collect) item.files[path] = content;
        if (path.endsWith('.png')) return pngBytes(content, path);
        if (path.endsWith('.json')) checkModel(content, path);
        return new TextEncoder().encode(content);
      }
      if (root && path.startsWith('assets/minecraft/')) {
        const vanilla = await getMinecraftSource(root);
        if (path.endsWith('.png') && vanilla.catalog.animatedTextures.includes(`${path}.mcmeta`)) animatedTextures.push(`${path}.mcmeta`);
        return vanilla.read(path);
      }
      if (path === 'assets/minecraft/models/item/generated.json' || path === 'assets/minecraft/models/item/handheld.json') {
        return new TextEncoder().encode('{"parent":"builtin/generated","gui_light":"front"}');
      }
      throw new Error(`缺少 ${path}，请一并选择依赖文件或导入资源包`);
    }
  };
}
