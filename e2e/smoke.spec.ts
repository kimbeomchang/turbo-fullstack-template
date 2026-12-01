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

test('recovers from a health request network failure through keyboard Retry', async ({ page }) => {
  const healthRoute = '**/api/health';
  await page.route(healthRoute, (route) => route.abort('failed'), { times: 1 });
  const failedRequest = page.waitForEvent('requestfailed', {
    predicate: (request) =>
      request.method() === 'GET' && new URL(request.url()).pathname === '/api/health',
  });
  await page.goto('/health');
  await failedRequest;
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText('The API could not be reached.');

  const retry = page.getByRole('button', { name: 'Retry' });
  for (const name of ['Home', 'Health', 'API docs']) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(retry).toBeFocused();
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/health',
  );
  await page.keyboard.press('Enter');
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  expect(response.fromServiceWorker()).toBe(false);
  expect(await response.json()).toMatchObject({
    success: true,
    error: null,
    data: { status: 'ok' },
  });
  await expect(page.getByRole('status')).toHaveText('API is healthy');
  await expect(alert).toHaveCount(0);
});
