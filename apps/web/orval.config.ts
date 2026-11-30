import { defineConfig } from 'orval';

export default defineConfig({
  health: {
    input: '../api/generated/openapi.json',
    output: {
      target: 'src/generated/health.ts',
      schemas: { type: 'zod', path: 'src/generated/schemas' },
      client: 'react-query',
      httpClient: 'fetch',
      clean: true,
      mock: { generators: [{ type: 'msw', generateEachHttpStatus: true, delay: false }] },
      override: {
        fetch: {
          includeHttpResponseReturnType: true,
          forceSuccessResponse: false,
          runtimeImplementationStyle: 'shared',
          runtimeValidation: true,
        },
        query: { signal: true },
      },
    },
  },
});
