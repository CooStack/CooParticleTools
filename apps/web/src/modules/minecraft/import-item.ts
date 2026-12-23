import { externalItemSource, externalModelPath, validateExternalItems, type ExternalItem } from './external-item.ts';
import { loadMinecraftModel, resolveTexture } from './models.ts';
import { resourcePath } from './resources.ts';

type Entry = Blob | Uint8Array;
const packLimit = 64 * 1024 * 1024;
const resourceFile = /(?:^|\/)assets\/[a-z0-9_.-]+\/(?:models\/.+\.json|textures\/.+\.png(?:\.mcmeta)?)$/;

function resourceName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1).toLowerCase();
}

/** 保留资源包目录；只有散选的文件才按文件名匹配模型依赖。 */
export async function indexItemFiles(files: File[]) {
  const entries = new Map<string, Entry>();
  let total = 0;
  function add(path: string, data: Entry) {
    if (path.split('/').some(part => !part || part === '.' || part === '..') || /[\\:\0]/.test(path)) {
      throw new Error(`资源路径无效：${path}`);
    }
    const canonical = path.match(resourceFile)?.[0].replace(/^\//, '') ?? resourceName(path);
    if (entries.has(canonical)) throw new Error(`资源重名：${canonical}，请使用保留目录的资源包`);
    entries.set(canonical, data);
  }
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    if (!file.webkitRelativePath && /\.(zip|jar)$/i.test(path)) {
      if (file.size > packLimit) throw new Error(`${file.name} 超过 64 MiB，请选择所需的模型与纹理`);
      const { unzipSync } = await import('three/addons/libs/fflate.module.js');
      const names = new Set<string>();
      let count = 0;
      const contents = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter({ name, size, originalSize }) {
        if (++count > 65535) throw new Error('压缩包条目过多，请选择所需的模型与纹理');
        if (!resourceFile.test(name)) return false;
        if (names.has(name)) throw new Error(`压缩包内资源重名：${name}`);
        names.add(name);
        total += Math.max(size, originalSize);
        if (total > packLimit) throw new Error('资源包解压后超过 64 MiB，请选择所需的模型与纹理');
        return true;
      } });
      for (const [name, bytes] of Object.entries(contents)) add(name, bytes);
    } else if (file.webkitRelativePath ? resourceFile.test(path) : /\.(json|png|png\.mcmeta)$/i.test(path)) {
      total += file.size;
      if (total > packLimit) throw new Error('所选资源超过 64 MiB，请缩小选择范围');
      add(path, file);
    }
  }
  const choices = [...entries.keys()].filter(path => /\.(json|png)$/i.test(path));
  if (!choices.length) throw new Error('未找到 PNG 或 Java 版模型 JSON，请检查资源包的 assets 目录');
  choices.sort((a, b) => Number(a.endsWith('.png')) - Number(b.endsWith('.png')) || a.localeCompare(b));
  return { choices, entries };
}

async function encode(data: Entry, png: boolean) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
  if (!png) return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export async function prepareExternalItem(root: string, entries: Map<string, Entry>, selected: string) {
  const entry = entries.get(selected);
  if (!entry) throw new Error('请先选择要导入的模型或纹理');
  const id = `cpd_external:${crypto.randomUUID()}`;
  const item: ExternalItem = { name: selected, files: {} };
  const standalone = selected.endsWith('.png');
  item.files[externalModelPath(id)] = standalone
    ? JSON.stringify({ parent: 'builtin/generated', textures: { layer0: id } }) : await encode(entry, false);
  const matched = new Map<string, string>();
  function lookup(path: string) {
    const exact = entries.get(path);
    if (exact) return exact;
    const name = resourceName(path);
    const loose = entries.get(name);
    if (!loose) return;
    const previous = matched.get(name);
    if (previous && previous !== path) throw new Error(`${previous} 和 ${path} 同名，请改用保留目录的资源包`);
    matched.set(name, path);
    return loose;
  }
  const source = externalItemSource(root, id, item, async path => {
    const parent = lookup(path);
    return parent && encode(parent, false);
  });
  const { parts: [{ data }] } = await loadMinecraftModel(source, { kind: 'item', id });
  const references = data.builtin === 'generated'
    ? Object.keys(data.textures ?? {}).filter(key => /^layer\d+$/.test(key)).map(key => `#${key}`)
    : data.elements?.flatMap(element => Object.values(element.faces).map(face => face.texture));
  if (!references?.length || data.builtin === 'entity') throw new Error(`${selected} 没有可预览的静态模型面或物品图层`);
  const textures = new Set(references.map(ref => resourcePath(resolveTexture(data, ref), 'textures', 'png')));
  for (const path of textures) {
    const image = standalone ? entry : lookup(path);
    if (!image) {
      if (root && path.startsWith('assets/minecraft/')) continue;
      throw new Error(`缺少纹理 ${path}，请同时选择模型和对应 PNG`);
    }
    item.files[path] = await encode(image, true);
    const metadata = standalone ? entries.get(`${selected}.mcmeta`) : lookup(`${path}.mcmeta`);
    if (metadata) item.files[`${path}.mcmeta`] = await encode(metadata, false);
  }
  validateExternalItems({ [id]: item });
  return { id, item };
}
