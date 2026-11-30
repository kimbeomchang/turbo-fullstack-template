import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3100';

export default defineConfig({
  testDir: './e2e',
  retries: 0,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'pnpm build && pnpm --filter api start',
    url: `${baseURL}/api/health`,
    env: {
      HOST: '127.0.0.1',
      PORT: '3100',
      NODE_ENV: 'production',
      SENTRY_DSN: '',
      VITE_SENTRY_DSN: '',
    },
    reuseExistingServer: false,
    timeout: 90000,
  },
});
