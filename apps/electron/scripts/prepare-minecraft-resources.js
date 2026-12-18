'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');

function prepareMinecraftResources(args = []) {
  const python = process.env.COO_PARTICLES_PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
  const child = spawnSync(python, ['-X', 'utf8', path.join(__dirname, 'prepare-minecraft-resources.py'), ...args], { stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error('Minecraft 内置资源准备失败。');
}

if (require.main === module) {
  try {
    prepareMinecraftResources(process.argv.slice(2));
  } catch (error) {
    console.error(`[minecraft-resources] ${error.message}`);
    process.exitCode = 1;
  }
}

// electron-builder 的所有打包入口都先核对资源包，而不是静默跳过缺失文件。
module.exports = () => prepareMinecraftResources();
