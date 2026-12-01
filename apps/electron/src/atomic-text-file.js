'use strict';

const fsp = require('node:fs/promises');
const path = require('node:path');

let temporaryFileSequence = 0;

async function writeTextFileAtomic(filePath, text, { overwrite = true } = {}) {
  const directory = path.dirname(filePath);
  const baseName = path.basename(filePath);
  const sequence = ++temporaryFileSequence;
  const temporaryPath = path.join(
    directory,
    `.${baseName}.${process.pid}.${Date.now()}.${sequence}.tmp`
  );

  await fsp.mkdir(directory, { recursive: true });
  try {
    await fsp.writeFile(temporaryPath, String(text || ''), { encoding: 'utf8', flag: 'wx' });
    if (overwrite) {
      await fsp.rename(temporaryPath, filePath);
    } else {
      try {
        await fsp.link(temporaryPath, filePath);
      } catch (error) {
        if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EINVAL'].includes(error.code)) throw error;
        await fsp.copyFile(temporaryPath, filePath, fsp.constants.COPYFILE_EXCL);
      }
    }
  } finally {
    await fsp.rm(temporaryPath, { force: true }).catch(() => {});
  }
}

module.exports = { writeTextFileAtomic };
