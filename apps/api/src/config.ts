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

const serverEnvironment = z.object({
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  WEB_DIST: z.string().trim().min(1).optional(),
  SENTRY_DSN: z.preprocess((value) => (value === '' ? undefined : value), optionalDsn),
  SENTRY_ENVIRONMENT: z.string().trim().min(1).optional(),
  SENTRY_RELEASE: z.string().trim().min(1).optional(),
  SENTRY_TRACES_SAMPLE_RATE: z
    .string()
    .trim()
    .min(1)
    .pipe(z.coerce.number<string>().min(0).max(1))
    .default(0.1),
  SENTRY_ENABLE_LOGS: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
});

export const validateEnvironment = (input: Record<string, unknown>) =>
  serverEnvironment.parse(input);
