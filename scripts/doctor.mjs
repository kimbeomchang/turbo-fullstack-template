import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'node:path';
import { fileURLToPath } from 'node:url';

const expectedNode = readFileSync(new URL('../.node-version', import.meta.url), 'utf8').trim();
const { packageManager } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const expectedPnpm = packageManager.slice('pnpm@'.length);

function checkVersion(name, actual, expected, fix) {
  if (actual === expected) {
    process.stdout.write(`${name} ${actual} matches the project pin.\n`);
    return;
  }
  console.error(`${name}: expected ${expected}, found ${actual}. ${fix}`);
  process.exitCode = 1;
}

checkVersion(
  'Node.js',
  process.versions.node,
  expectedNode,
  `Install and activate Node.js ${expectedNode}.`,
);

const pnpm = spawnSync('pnpm', ['--version'], {
  // The filesystem root keeps the probe outside the project even when TMPDIR points into it.
  cwd: parse(fileURLToPath(import.meta.url)).root,
  encoding: 'utf8',
  shell: process.platform === 'win32',
  timeout: 5000,
  env: { ...process.env, COREPACK_ENABLE_NETWORK: '0' },
});
checkVersion(
  'pnpm',
  pnpm.status === 0 ? pnpm.stdout.trim() : 'no working pnpm on PATH',
  expectedPnpm,
  `Run npm install --global ${packageManager}, then verify pnpm is on PATH.`,
);
