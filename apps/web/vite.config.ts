import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { z } from 'zod';

export const proxyTarget = z.url({ protocol: /^https?$/ });

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'API_PROXY_TARGET');
  const target = proxyTarget.parse(env.API_PROXY_TARGET ?? 'http://127.0.0.1:3000');
  return {
    plugins: [react()],
    publicDir: command === 'serve' && mode === 'mock' ? 'mocks-public' : false,
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: mode === 'mock' ? undefined : { '/api': { target } },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./test/setup.ts'],
    },
  };
});
