'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const electronRoot = path.join(repoRoot, 'apps', 'electron');
const rootPackagePath = path.join(repoRoot, 'package.json');
const electronBuilderCli = require.resolve('electron-builder/cli.js');

function readReleaseVersion() {
  const rootPackage = JSON.parse(fs.readFileSync(rootPackagePath, 'utf8'));
  const version = String(rootPackage.version || '').trim();
  if (!version) {
    throw new Error(`Missing release version in ${rootPackagePath}`);
  }
  return version;
}

const version = readReleaseVersion();
const child = spawn(process.execPath, [
  electronBuilderCli,
  '--win',
  'nsis',
  '--x64',
  `--config.extraMetadata.version=${version}`,
], {
  cwd: electronRoot,
  env: process.env,
  stdio: 'inherit',
  windowsHide: true,
});

child.once('error', (error) => {
  console.error(`Unable to start electron-builder: ${error.message}`);
  process.exitCode = 1;
});

child.once('exit', (code, signal) => {
  if (signal) {
    console.error(`electron-builder exited because of signal ${signal}`);
    process.exitCode = 1;
    return;
  }
  process.exitCode = code ?? 1;
});
