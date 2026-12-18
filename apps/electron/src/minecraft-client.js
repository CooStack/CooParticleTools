'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { crc32 } = require('node:zlib');
const { fromBufferPromise } = require('yauzl');
const registry = require('./minecraft-1.21.1-registry.json');

const maxArchiveBytes = 128 * 1024 * 1024;
const maxAssetBytes = 16 * 1024 * 1024;
const maxEntries = 100_000;
const versionEntry = 'version.json';
const languageEntry = 'assets/minecraft/lang/en_us.json';
const chineseLanguageEntry = 'assets/minecraft/lang/zh_cn.json';
const chineseLanguageHash = 'de1ae476a280886cd270351333c1f05e4ee9c5a5';
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
let cachedClient;

function isResourcePath(name) {
  return typeof name === 'string' && /^assets\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)+$/.test(name)
    && !name.split('/').some((part) => part === '.' || part === '..');
}

function fileRevision({ dev, ino, size, mtimeNs, ctimeNs }) {
  return `${dev}:${ino}:${size}:${mtimeNs}:${ctimeNs}`;
}

async function archiveSnapshot(filePath) {
  const file = await fs.open(filePath, 'r');
  try {
    const initial = await file.stat({ bigint: true });
    if (!initial.isFile() || initial.size > maxArchiveBytes) throw new Error('客户端包不是普通文件或超过 128 MiB。');
    const revision = fileRevision(initial);
    if (cachedClient?.filePath === filePath && cachedClient.revision === revision) return cachedClient;

    const data = Buffer.allocUnsafe(Number(initial.size));
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (!bytesRead) throw new Error('读取时客户端包被截断。');
      offset += bytesRead;
    }
    if (fileRevision(await file.stat({ bigint: true })) !== revision) throw new Error('读取时客户端包发生变化，请重试。');
    return { filePath, revision, data };
  } finally {
    await file.close();
  }
}

async function installedChineseLanguage(filePath) {
  const versionFolder = path.dirname(filePath);
  const versionsFolder = path.dirname(versionFolder);
  if (path.basename(versionsFolder) !== 'versions') return null;
  const source = path.join(path.dirname(versionsFolder), 'assets', 'objects', chineseLanguageHash.slice(0, 2), chineseLanguageHash);
  try {
    const stats = await fs.stat(source);
    if (!stats.isFile() || stats.size !== 572722) throw new Error('启动器的简体中文语言文件大小不符。');
    const bytes = await fs.readFile(source);
    if (createHash('sha1').update(bytes).digest('hex') !== chineseLanguageHash) throw new Error('启动器的简体中文语言文件校验失败。');
    return JSON.parse(bytes);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function indexClient(data, filePath) {
  const zip = await fromBufferPromise(data, { strictFileNames: true });
  try {
    if (zip.entryCount > maxEntries) throw new Error('客户端包包含过多条目。');
    const entries = new Map();
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (name !== versionEntry && !isResourcePath(name)) continue;
      if (entries.has(name)) throw new Error(`包内有重复条目：${name}`);
      entries.set(name, entry);
    }
    async function readEntry(name, limit = maxAssetBytes) {
      const entry = entries.get(name);
      if (!entry) throw new Error(`包内缺少 ${name}`);
      if (entry.uncompressedSize > limit) throw new Error(`包内资源过大：${name}`);
      const stream = await zip.openReadStreamPromise(entry);
      const chunks = [];
      let checksum = 0;
      for await (const chunk of stream) {
        checksum = crc32(chunk, checksum);
        chunks.push(chunk);
      }
      if (checksum !== entry.crc32) throw new Error(`包内资源校验失败：${name}`);
      return Buffer.concat(chunks);
    }

    const metadata = JSON.parse(await readEntry(versionEntry, 32 * 1024));
    const version = metadata?.id;
    if (typeof version !== 'string' || !version.length || version.trim() !== version) {
      throw new Error('包内版本信息无效。');
    }
    const language = JSON.parse(await readEntry(languageEntry));
    if (!language || typeof language !== 'object' || Array.isArray(language) || !Object.keys(language).length) {
      throw new Error('包内原版语言表无效。');
    }
    const textureEntry = [...entries.keys()].find((name) => /^assets\/minecraft\/textures\/.+\.png$/.test(name));
    if (!textureEntry || !(await readEntry(textureEntry)).subarray(0, pngSignature.length).equals(pngSignature)) {
      throw new Error('包内缺少有效的原版纹理。');
    }

    const resources = [];
    for (const kind of ['block', 'item']) {
      for (const resource of kind === 'block' ? Object.keys(registry.block) : registry.item) {
        const blockKey = `block.minecraft.${resource}`;
        const itemKey = `item.minecraft.${resource}`;
        const key = kind === 'block' || !language[itemKey] && language[blockKey] ? blockKey : itemKey;
        const label = language[key];
        const properties = kind === 'block' ? registry.block[resource] : undefined;
        resources.push({ kind, id: `minecraft:${resource}`, key, label: typeof label === 'string' ? label : resource, properties });
      }
    }

    return {
      version,
      async catalog() {
        const translation = entries.has(chineseLanguageEntry)
          ? JSON.parse(await readEntry(chineseLanguageEntry)) : await installedChineseLanguage(filePath);
        return {
          locale: translation ? 'zh_cn' : 'en_us',
          animatedTextures: [...entries.keys()].filter(name => /\/textures\/.+\.png\.mcmeta$/.test(name)),
          resources: resources.map(({ key, ...entry }) => ({ ...entry, name: translation?.[key] || entry.label }))
        };
      },
      async read(name) {
        if (!isResourcePath(name)) throw new Error('只能读取客户端包 assets 下的资源。');
        try {
          return await readEntry(name);
        } catch (cause) {
          throw new Error(`无法读取客户端资源 ${name}：${cause.message}`, { cause });
        }
      }
    };
  } catch (error) {
    zip.close();
    throw error;
  }
}

async function loadMinecraftClient(filePath, target) {
  let snapshot;
  let client;
  try {
    if (typeof filePath !== 'string' || path.extname(filePath).toLowerCase() !== '.jar') {
      throw new Error('请选择 Minecraft Java 客户端 .jar 文件。');
    }
    snapshot = await archiveSnapshot(filePath);
    client = snapshot.client || { ...await indexClient(snapshot.data, filePath), revision: snapshot.revision };
  } catch (cause) {
    const detail = cause.code === 'ENOENT' ? '文件不存在，请重新选择。' : cause.message;
    const name = typeof filePath === 'string' ? `“${path.basename(filePath)}”` : '';
    throw new Error(`无法读取 Minecraft 客户端包${name}：${detail}`, { cause });
  }
  if (client.version !== target.version) {
    throw new Error(`客户端包“${path.basename(filePath)}”是 Minecraft ${client.version}，与工作区目标 ${target.version} 不匹配。`);
  }
  cachedClient = { filePath, revision: snapshot.revision, client };
  return client;
}

module.exports = { loadMinecraftClient };
