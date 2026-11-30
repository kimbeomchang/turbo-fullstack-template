import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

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
  // Outside the repository, pnpm and its shims cannot read this project's pin before reporting.
  cwd: tmpdir(),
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
