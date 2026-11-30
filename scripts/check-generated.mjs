import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { posix } from 'node:path';

const directories = ['apps/api/generated', 'apps/web/src/generated'];
const worker = 'apps/web/mocks-public/mockServiceWorker.js';
const tracked = execFileSync('git', ['ls-files', '-z', '--', ...directories, worker], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean)
  .sort();

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(directory, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

function assertInventory() {
  const actual = [...directories.flatMap(files), worker].sort();
  if (JSON.stringify(actual) !== JSON.stringify(tracked)) {
    const extra = actual.filter((path) => !tracked.includes(path));
    const missing = tracked.filter((path) => !actual.includes(path));
    throw new Error(
      `Generated inventory differs. Extra: ${extra.join(', ')}. Missing: ${missing.join(', ')}.`,
    );
  }
}

assertInventory();
execFileSync('pnpm', ['api:generate'], { stdio: 'inherit' });
assertInventory();
execFileSync('git', ['diff', '--exit-code', 'HEAD', '--', ...directories, worker], {
  stdio: 'inherit',
});
