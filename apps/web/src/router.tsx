import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
} from '@tanstack/react-router';
import { env } from './env';
import { healthOptions } from './health';
import { HealthPanel } from './health-panel';
import { reportUnexpectedError } from './observability';

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <main>
      <h1>{env.VITE_APP_NAME ?? 'Fullstack Template'}</h1>
      <nav aria-label="Main">
        <Link to="/">Home</Link>
        <Link to="/health">Health</Link>
        <a href="/api/docs">API docs</a>
      </nav>
      <Outlet />
    </main>
  ),
  notFoundComponent: () => <p>Page not found</p>,
});

const home = createRoute({ getParentRoute: () => root, path: '/', component: HealthPanel });
const health = createRoute({
  getParentRoute: () => root,
  path: '/health',
  component: HealthPanel,
  loader: ({ context, preload }) => {
    if (preload) void context.queryClient.prefetchQuery(healthOptions());
  },
});

export function makeRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree: root.addChildren([home, health]),
    context: { queryClient },
    defaultErrorComponent: () => <p role="alert">Something went wrong loading this page.</p>,
    defaultOnCatch: (error) => reportUnexpectedError(error, 'route'),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
