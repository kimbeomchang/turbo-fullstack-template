import { createEnv } from '@t3-oss/env-core';
import { z } from 'zod';

const optionalDsn = z
  .url({ protocol: /^https?$/ })
  .pipe(
    z.string().refine((value) => {
      const url = new URL(value);
      return Boolean(
        /^\w+$/.test(url.username) &&
          !url.password &&
          /\/\d+$/.test(url.pathname) &&
          !url.search &&
          !url.hash,
      );
    }, 'Expected a public Sentry DSN'),
  )
  .optional();

export function publicEnvironment(
  runtimeEnv: Record<string, string | number | boolean | undefined>,
) {
  return createEnv({
    clientPrefix: 'VITE_',
    client: {
      VITE_APP_NAME: z.string().trim().min(1).optional(),
      VITE_SENTRY_DSN: z.preprocess((value) => (value === '' ? undefined : value), optionalDsn),
      VITE_SENTRY_ENVIRONMENT: z.string().trim().min(1).optional(),
      VITE_SENTRY_RELEASE: z.string().trim().min(1).optional(),
      VITE_SENTRY_TRACES_SAMPLE_RATE: z
        .string()
        .trim()
        .min(1)
        .pipe(z.coerce.number<string>().min(0).max(1))
        .default(0.1),
      VITE_SENTRY_ENABLE_LOGS: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
    },
    runtimeEnv: {
      VITE_APP_NAME: runtimeEnv.VITE_APP_NAME,
      VITE_SENTRY_DSN: runtimeEnv.VITE_SENTRY_DSN,
      VITE_SENTRY_ENVIRONMENT: runtimeEnv.VITE_SENTRY_ENVIRONMENT,
      VITE_SENTRY_RELEASE: runtimeEnv.VITE_SENTRY_RELEASE,
      VITE_SENTRY_TRACES_SAMPLE_RATE: runtimeEnv.VITE_SENTRY_TRACES_SAMPLE_RATE,
      VITE_SENTRY_ENABLE_LOGS: runtimeEnv.VITE_SENTRY_ENABLE_LOGS,
    },
  });
}

export const env = publicEnvironment(import.meta.env);
