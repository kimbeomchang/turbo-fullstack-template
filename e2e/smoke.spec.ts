import { expect, test } from '@playwright/test';

test('serves the built SPA, API and OpenAPI documentation on one origin', async ({
  page,
  request,
}) => {
  const healthPromise = page.waitForResponse((response) => response.url().endsWith('/api/health'));
  await page.goto('/health');
  const health = await healthPromise;
  expect(health.fromServiceWorker()).toBe(false);
  expect(health.headers()['cache-control']).toBe('no-store');
  await expect(page.getByRole('status')).toHaveText('API is healthy');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page).toHaveURL('/');

  const docs = await request.get('/api/docs');
  expect(docs.ok()).toBe(true);
  expect(await docs.text()).toContain('/api/openapi.json');

  const spec = await request.get('/api/openapi.json');
  expect((await spec.json()).paths['/api/health'].get.operationId).toBe('getHealth');
  const missing = await request.get('/api/missing', { headers: { accept: 'text/html' } });
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toMatchObject({ error: { code: 'COMMON.NOT_FOUND' } });
  expect((await request.get('/assets/missing.js')).status()).toBe(404);
  expect((await request.get('/mockServiceWorker.js')).status()).toBe(404);
});
