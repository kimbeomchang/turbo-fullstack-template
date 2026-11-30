import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, HttpResponse, http } from 'msw';
import { expect, it } from 'vitest';
import { publicEnvironment } from '../src/env';
import {
  getGetHealthMockHandler400,
  getGetHealthMockHandler422,
} from '../src/generated/health.msw';
import { fetchHealth } from '../src/health';
import { HealthPanel } from '../src/health-panel';
import { healthFailure, healthSuccess } from '../src/mocks/handlers';
import { server } from './setup';

it('moves from loading through an error to recovery on manual retry', async () => {
  server.use(healthFailure());
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <HealthPanel />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('status')).toHaveTextContent('Checking');
  expect(await screen.findByRole('alert')).toHaveTextContent('Unexpected server error');
  server.use(healthSuccess());
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('API is healthy')).toBeVisible();
  client.clear();
});

it('validates the JSON contracts for actual HTTP statuses', async () => {
  await expect(fetchHealth()).resolves.toMatchObject({ status: 200, data: { success: true } });
  server.use(
    getGetHealthMockHandler400({
      success: false,
      data: null,
      error: {
        code: 'COMMON.VALIDATION',
        message: 'Invalid request',
        requestId: 'mock-400',
        details: [{ path: 'check', message: 'Invalid value' }],
      },
    }),
  );
  await expect(fetchHealth()).resolves.toMatchObject({ status: 400, data: { success: false } });
  server.use(
    getGetHealthMockHandler422({
      success: false,
      data: null,
      error: {
        code: 'HEALTH.UNSUPPORTED_CHECK',
        message: 'Unsupported',
        requestId: 'mock-422',
        details: { check: 'extended' },
      },
    }),
  );
  await expect(fetchHealth({ check: 'extended' })).resolves.toMatchObject({
    status: 422,
    data: { error: { details: { check: 'extended' } } },
  });
  server.use(healthFailure());
  await expect(fetchHealth()).resolves.toMatchObject({ status: 500, data: { success: false } });
});

it.each([
  [200, { success: true, error: null, data: { status: 'wrong' } }],
  [400, { success: false, error: { code: 'COMMON.VALIDATION' }, data: null }],
  [500, { success: true }],
  [429, { success: false }],
] as const)('rejects an invalid payload for HTTP %i', async (status, payload) => {
  server.use(http.get('*/api/health', () => HttpResponse.json(payload, { status })));
  await expect(fetchHealth()).rejects.toMatchObject({ kind: 'malformed' });
});

it('distinguishes malformed JSON, network failure, timeout and cancel', async () => {
  server.use(
    http.get(
      '*/api/health',
      () =>
        new HttpResponse('{', {
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
  await expect(fetchHealth()).rejects.toMatchObject({ kind: 'malformed' });
  server.use(http.get('*/api/health', () => HttpResponse.error()));
  await expect(fetchHealth()).rejects.toMatchObject({ kind: 'network' });
  server.use(
    http.get('*/api/health', async () => {
      await delay(40);
      return HttpResponse.json({});
    }),
  );
  await expect(fetchHealth(undefined, undefined, 5)).rejects.toMatchObject({ kind: 'timeout' });
  const controller = new AbortController();
  const result = fetchHealth(undefined, controller.signal);
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
});

it('rejects invalid public configuration', () => {
  expect(() => publicEnvironment({ VITE_APP_NAME: '' })).toThrow('Invalid environment variables');
});
