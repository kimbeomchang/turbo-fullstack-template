import type { ChildProcess } from 'node:child_process';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';

type Span = {
  trace_id: string;
  span_id: string;
  parent_span_id?: string;
  name: string;
  attributes: Record<string, { value: unknown }>;
};
type Event = { tags?: Record<string, string>; contexts?: { trace?: { trace_id?: string } } };
type Log = {
  trace_id?: string;
  body: string;
  level: string;
  attributes: Record<string, { value: unknown }>;
};
type Item =
  | { type: 'event'; payload: Event }
  | { type: 'span'; payload: { items: Span[] } }
  | { type: 'log'; payload: { items: Log[] } };
const envelopes: { project: string; items: Item[]; raw: string }[] = [];

const collector = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', '*');
  if (request.method === 'POST') {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const raw = (
      request.headers['content-encoding'] === 'gzip' ? gunzipSync(bytes) : bytes
    ).toString('utf8');
    const [, ...lines] = raw.trim().split('\n');
    const items: Item[] = [];
    for (let i = 0; i < lines.length; i += 2) {
      const { type } = JSON.parse(lines[i]);
      if (type === 'event' || type === 'span' || type === 'log') {
        items.push({ type, payload: JSON.parse(lines[i + 1]) });
      }
    }
    envelopes.push({ project: request.url?.split('/')[2] ?? '', items, raw });
  }
  response.setHeader('Content-Type', 'application/json');
  response.end('{}');
});

const apiCwd = resolve('apps/api');
let ingest: string;
let enabledDist: string;

function projectItems(project: '1' | '2') {
  return envelopes.filter((entry) => entry.project === project).flatMap((entry) => entry.items);
}
function spans(project: '1' | '2') {
  return projectItems(project).flatMap((item) => (item.type === 'span' ? item.payload.items : []));
}
function logs(project: '1' | '2') {
  return projectItems(project).flatMap((item) => (item.type === 'log' ? item.payload.items : []));
}
function events(project: '1' | '2') {
  return projectItems(project).flatMap((item) => (item.type === 'event' ? [item.payload] : []));
}
function dsn(project: '1' | '2') {
  return `${ingest.replace('://', '://testkey@')}/${project}`;
}

async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  if (!address || typeof address === 'string') throw new Error('Expected an ephemeral port');
  await new Promise<void>((resolve, reject) =>
    socket.close((err) => (err ? reject(err) : resolve())),
  );
  return address.port;
}

async function withProcess(
  command: string,
  args: string[],
  cwd: string,
  settings: Record<string, string>,
  callback: (origin: string, output: () => string) => Promise<void>,
  setPort: (port: string) => string[] = () => [],
) {
  const port = String(await freePort());
  const child = spawn(command, [...args, ...setPort(port)], {
    cwd,
    env: { ...process.env, ...settings, HOST: '127.0.0.1', PORT: port },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  const origin = `http://127.0.0.1:${port}`;
  try {
    await expect
      .poll(
        async () => {
          if (child.exitCode !== null) throw new Error(output);
          return fetch(`${origin}/api/health`).then(
            (r) => r.status,
            () => 0,
          );
        },
        { timeout: 15000 },
      )
      .toBe(200);
    await callback(origin, () => output);
  } finally {
    await stop(child);
  }
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
}

const serverSettings = (enabled: boolean, webDist: string) => ({
  SENTRY_DSN: enabled ? dsn('2') : '',
  SENTRY_TRACES_SAMPLE_RATE: '1',
  SENTRY_ENABLE_LOGS: 'true',
  WEB_DIST: resolve(webDist),
});
const browserSettings = () => ({
  VITE_SENTRY_DSN: dsn('1'),
  VITE_SENTRY_TRACES_SAMPLE_RATE: '1',
  VITE_SENTRY_ENABLE_LOGS: 'true',
});

test.beforeAll(async () => {
  collector.listen(0, '127.0.0.1');
  await once(collector, 'listening');
  const address = collector.address();
  if (!address || typeof address === 'string') throw new Error('Expected an ephemeral port');
  ingest = `http://127.0.0.1:${address.port}`;

  enabledDist = mkdtempSync(join(tmpdir(), 'template-sentry-'));
  execFileSync(
    'pnpm',
    ['--filter', 'web', 'exec', 'vite', 'build', '--emptyOutDir', '--outDir', enabledDist],
    {
      env: { ...process.env, ...browserSettings() },
      stdio: 'inherit',
    },
  );
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => collector.close(() => resolve()));
  if (enabledDist) rmSync(enabledDist, { recursive: true, force: true });
});

for (const [browserEnabled, apiEnabled] of [
  [false, false],
  [false, true],
  [true, false],
  [true, true],
]) {
  test(`built app telemetry with browser ${browserEnabled} and API ${apiEnabled}`, async ({
    page,
  }) => {
    const firstBrowserSpan = spans('1').length;
    const firstServerSpan = spans('2').length;
    await withProcess(
      process.execPath,
      ['dist/main.js'],
      apiCwd,
      serverSettings(apiEnabled, browserEnabled ? enabledDist : 'apps/web/dist'),
      async (origin) => {
        const request = page.waitForRequest((entry) => entry.url() === `${origin}/api/health`);
        await page.goto(`${origin}/health`);
        await expect(page.getByRole('status')).toHaveText('API is healthy');
        const headers = await (await request).allHeaders();
        if (!browserEnabled) {
          expect(headers['sentry-trace']).toBeUndefined();
          expect(headers.baggage).toBeUndefined();
          if (apiEnabled)
            await expect.poll(() => spans('2').length).toBeGreaterThan(firstServerSpan);
          return;
        }
        const [traceId, spanId] = expectTraceHeaders(headers);
        await expect
          .poll(() =>
            spans('1')
              .slice(firstBrowserSpan)
              .some((span) => span.trace_id === traceId && span.span_id === spanId),
          )
          .toBe(true);
        if (apiEnabled) {
          await expectServerChild(traceId, spanId);
        } else {
          expect(
            spans('2')
              .slice(firstServerSpan)
              .some((span) => span.trace_id === traceId),
          ).toBe(false);
        }
      },
    );
  });
}

function expectTraceHeaders(headers: Record<string, string>) {
  expect(headers['sentry-trace']).toMatch(/^[a-f0-9]{32}-[a-f0-9]{16}-1$/);
  const [traceId, spanId] = headers['sentry-trace'].split('-');
  expect(headers.baggage).toContain(`sentry-trace_id=${traceId}`);
  return [traceId, spanId];
}

async function expectServerChild(traceId: string, spanId: string) {
  await expect
    .poll(
      () =>
        spans('2').find((span) => span.trace_id === traceId && span.parent_span_id === spanId)
          ?.name,
    )
    .toContain('/api/health');
}

test('Vite dev proxy preserves trace context and propagation stays on the same-origin API', async ({
  page,
}) => {
  await withProcess(
    process.execPath,
    ['--require', 'ts-node/register/transpile-only', 'src/main.ts'],
    apiCwd,
    serverSettings(true, 'apps/web/dist'),
    async (apiOrigin) => {
      await withProcess(
        process.execPath,
        ['node_modules/vite/bin/vite.js', '--port'],
        resolve('apps/web'),
        { ...browserSettings(), API_PROXY_TARGET: apiOrigin },
        async (origin) => {
          const request = page.waitForRequest((entry) => entry.url() === `${origin}/api/health`);
          await page.goto(`${origin}/`);
          await expect(page.getByRole('status')).toHaveText('API is healthy');
          const [traceId, spanId] = expectTraceHeaders(await (await request).allHeaders());
          await expectServerChild(traceId, spanId);

          for (const url of [`${origin}/api-not`, `${ingest}/api/unrelated`]) {
            const outgoing = page.waitForRequest((entry) => entry.url() === url);
            await page.evaluate(async (url) => {
              await fetch(url);
            }, url);
            const headers = await (await outgoing).allHeaders();
            expect(headers['sentry-trace']).toBeUndefined();
            expect(headers.baggage).toBeUndefined();
          }
        },
        (port) => [port],
      );
    },
  );
});

test('collects a single browser failure and a scoped warning, ignoring 4xx and cancellation', async ({
  page,
}) => {
  const startErrors = events('1').length;
  const startLogs = logs('1').length;
  await withProcess(
    process.execPath,
    ['dist/main.js'],
    apiCwd,
    serverSettings(false, enabledDist),
    async (origin) => {
      const health = `${origin}/api/health`;
      await page.route(
        health,
        (route) =>
          route.fulfill({
            status: 422,
            json: {
              success: false,
              data: null,
              error: {
                code: 'HEALTH.UNSUPPORTED_CHECK',
                requestId: 'fixture',
                message: 'Expected rejection',
                details: { check: 'extended' },
              },
            },
          }),
        { times: 1 },
      );
      await page.goto(`${origin}/`);
      await expect(page.getByRole('alert')).toHaveText('Expected rejection');

      // Cancel an in-flight API fetch before it produces a response.
      await page.evaluate(async () => {
        const controller = new AbortController();
        const request = fetch('/api/health', { signal: controller.signal });
        controller.abort();
        await request.catch(() => {});
      });

      await page.route(
        health,
        (route) =>
          route.fulfill({
            status: 200,
            json: { privateValue: 'telemetry-secret-fixture' },
          }),
        { times: 1 },
      );
      await page.getByRole('button', { name: 'Retry' }).click();
      await expect(page.getByRole('alert')).toHaveText('The API returned an invalid response.');
      await expect
        .poll(() => events('1').slice(startErrors))
        .toMatchObject([{ tags: { operation: 'health.check' } }]);
      await expect
        .poll(() => logs('1').slice(startLogs), { timeout: 10000 })
        .toMatchObject([
          {
            body: 'Web operation failed',
            level: 'warn',
            attributes: {
              operation: { value: 'health.check' },
              failure_kind: { value: 'malformed' },
            },
          },
        ]);
      expect(events('1').slice(startErrors)).toHaveLength(1);
      expect(envelopes.map((entry) => entry.raw).join('')).not.toContain(
        'telemetry-secret-fixture',
      );
    },
  );
});

test('reports concurrent genuine Nest 500s once and correlates each response, error, log and span', async ({
  request,
}) => {
  const startErrors = events('2').length;
  const startLogs = logs('2').length;
  const privateValue = 'telemetry-secret-fixture';
  await withProcess(
    process.execPath,
    ['--require', 'ts-node/register/transpile-only', 'test/sentry-fixture.ts'],
    apiCwd,
    serverSettings(true, 'apps/web/dist'),
    async (origin, output) => {
      const expected = await request.get(`${origin}/api/health?check=extended`);
      expect(expected.status()).toBe(422);
      const missing = await request.get(`${origin}/api/missing/${privateValue}`, {
        headers: { 'user-agent': privateValue },
      });
      expect(missing.status()).toBe(404);
      const responses = await Promise.all(
        ['registered', 'unexpected'].map((fault) =>
          request.post(`${origin}/api/telemetry-fixture/${privateValue}?query=${privateValue}`, {
            data: { fault, privateValue },
            headers: {
              cookie: `fixture=${privateValue}`,
              'x-request-id': privateValue,
              'user-agent': privateValue,
            },
          }),
        ),
      );
      const ids = await Promise.all(
        responses.map(async (response) => {
          expect(response.status()).toBe(500);
          const requestId = response.headers()['x-request-id'];
          expect(requestId).toMatch(/^[a-f0-9-]{36}$/);
          expect(await response.json()).toMatchObject({
            error: { code: 'COMMON.INTERNAL', message: 'Unexpected server error', requestId },
          });
          expect(output()).toContain(`Request ${requestId} failed`);
          return requestId;
        }),
      );
      expect(new Set(ids).size).toBe(2);
      await expect
        .poll(() =>
          events('2')
            .slice(startErrors)
            .map((event) => event.tags?.request_id)
            .sort(),
        )
        .toEqual([...ids].sort());
      await expect
        .poll(
          () =>
            logs('2')
              .slice(startLogs)
              .map((log) => log.attributes.request_id.value)
              .sort(),
          { timeout: 10000 },
        )
        .toEqual([...ids].sort());
      for (const id of ids) {
        const event = events('2').find((event) => event.tags?.request_id === id);
        const log = logs('2').find((log) => log.attributes.request_id.value === id);
        expect(log).toMatchObject({
          body: 'API request failed',
          level: 'error',
          trace_id: event?.contexts?.trace?.trace_id,
          attributes: { status_code: { value: 500 } },
        });
        expect(event?.contexts?.trace?.trace_id).toMatch(/^[a-f0-9]{32}$/);
        await expect
          .poll(() => spans('2').find((span) => span.attributes.request_id?.value === id)?.trace_id)
          .toBe(event?.contexts?.trace?.trace_id);
      }
      await expect
        .poll(() =>
          spans('2').some((span) => span.attributes['http.response.status_code']?.value === 404),
        )
        .toBe(true);
      expect({
        logs: output().includes(privateValue),
        envelopes: envelopes
          .map((entry) => entry.raw)
          .join('')
          .includes(privateValue),
      }).toEqual({ logs: false, envelopes: false });
    },
  );
});
