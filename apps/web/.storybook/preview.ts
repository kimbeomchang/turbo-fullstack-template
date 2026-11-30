import type { Preview } from '@storybook/react-vite';
import type { RequestHandler } from 'msw';
import { setupWorker } from 'msw/browser';
import '../src/style.css';

const worker = setupWorker();
const preview: Preview = {
  loaders: [
    async ({ parameters }) => {
      const handlers: RequestHandler[] = parameters.handlers ?? [];
      worker.resetHandlers(...handlers);
      await worker.start({
        serviceWorker: { url: new URL('./mockServiceWorker.js', location.href).pathname },
        onUnhandledRequest: 'bypass',
      });
      return {};
    },
  ],
};

export default preview;
