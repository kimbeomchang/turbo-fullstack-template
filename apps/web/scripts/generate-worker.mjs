import { copyFileSync, mkdirSync } from 'node:fs';

const directory = new URL('../mocks-public/', import.meta.url);
mkdirSync(directory, { recursive: true });
copyFileSync(
  new URL(import.meta.resolve('msw/mockServiceWorker.js')),
  new URL('mockServiceWorker.js', directory),
);
