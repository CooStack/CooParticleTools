const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const vm = require('node:vm');

const zipScript = require.resolve('../../../web/public/editors/assets/shader_builder/js/jszip.min.js');
const fixtureModule = { exports: {} };
vm.runInNewContext(require('node:fs').readFileSync(zipScript, 'utf8'), {
  module: fixtureModule, exports: fixtureModule.exports, require: createRequire(zipScript), Buffer, Uint8Array,
  ArrayBuffer, setImmediate, clearImmediate
});
const JSZip = fixtureModule.exports;

const languagePath = 'assets/minecraft/lang/en_us.json';
const texturePath = 'assets/minecraft/textures/block/stone.png';

async function writeClientArchive(filePath, { version = '1.21.1', block = 'Original stone', corrupt = false } = {}) {
  const zip = new JSZip();
  zip.file('version.json', JSON.stringify({ id: version }));
  zip.file(languagePath, JSON.stringify({ 'block.minecraft.stone': block }), { compression: 'STORE' });
  zip.file(texturePath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFd0AAAAASUVORK5CYII=', 'base64'));
  zip.file('main.class', 'This entry must never be loaded.');
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  if (corrupt) {
    const offset = bytes.indexOf(Buffer.from(block));
    if (offset < 0) throw new Error('Fixture must store the language text without compression');
    bytes[offset] ^= 1;
  }
  await fs.writeFile(filePath, bytes);
}

module.exports = { languagePath, texturePath, writeClientArchive };
