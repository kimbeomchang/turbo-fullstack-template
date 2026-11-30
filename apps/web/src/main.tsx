import { ErrorBoundary } from '@sentry/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initializeSentry, reportUnexpectedError } from './observability';
import { makeRouter } from './router';
import './style.css';

const queryClient = new QueryClient();
const router = makeRouter(queryClient);
initializeSentry(router);

async function start() {
  if (import.meta.env.DEV && import.meta.env.MODE === 'mock') {
    const { worker } = await import('./mocks/browser');
    await worker.start({ onUnhandledRequest: 'bypass' });
  }
  const element = document.getElementById('root');
  if (!element) throw new Error('Missing root element');
  createRoot(element).render(
    <StrictMode>
      <ErrorBoundary fallback={<p role="alert">Something went wrong loading the app.</p>}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}

void start().catch((error: unknown) => {
  reportUnexpectedError(error, 'startup');
  const element = document.getElementById('root');
  if (element) {
    element.setAttribute('role', 'alert');
    element.textContent = 'Something went wrong starting the app.';
  }
});
