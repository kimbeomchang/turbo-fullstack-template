import * as Sentry from '@sentry/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, notFound, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const events = vi.hoisted(() => [] as unknown[]);
vi.mock('@sentry/react', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sentry>();
  return {
    ...sdk,
    init: (options: Parameters<typeof sdk.init>[0]) =>
      sdk.init({
        ...options,
        transport: () => ({
          async send(envelope) {
            for (const [header, payload] of envelope[1]) {
              if (header.type === 'event') events.push(payload);
            }
            return { statusCode: 200 };
          },
          async flush() {
            return true;
          },
        }),
      }),
  };
});

afterEach(async () => {
  await Sentry.close();
  events.length = 0;
  vi.unstubAllEnvs();
});

it.each(['loader', 'render', 'missing'])(
  'uses the route boundary for a %s outcome',
  async (kind) => {
    vi.resetModules();
    vi.stubEnv('VITE_SENTRY_DSN', 'http://testkey@127.0.0.1:1/1');
    vi.stubEnv('VITE_SENTRY_TRACES_SAMPLE_RATE', '0');
    const { makeRouter } = await import('../src/router');
    const { initializeSentry } = await import('../src/observability');
    const queryClient = new QueryClient();
    const router = makeRouter(queryClient);
    router.update({
      ...router.options,
      history: createMemoryHistory({ initialEntries: ['/health'] }),
    });
    const route = router.routesById['/health'];
    if (kind === 'render') {
      route.update({
        component: () => {
          throw new Error('private-render-fixture');
        },
      });
    } else {
      route.updateLoader({
        loader: () => {
          if (kind === 'missing') throw notFound();
          throw new Error('private-loader-fixture');
        },
      });
    }
    initializeSentry(router);

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    if (kind === 'missing') {
      expect(await screen.findByText('Page not found')).toBeVisible();
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Something went wrong loading this page.',
      );
    }
    await Sentry.flush();
    expect(events).toHaveLength(kind === 'missing' ? 0 : 1);
    if (kind !== 'missing') {
      expect(events[0]).toMatchObject({ tags: { operation: 'route' } });
      expect(JSON.stringify(events[0])).not.toContain(`private-${kind}-fixture`);
    }
  },
);
