import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { validateEnvironment } from './config';

type Sentry = typeof import('@sentry/nestjs');

function instrument(): Sentry | undefined {
  // Match ConfigModule's working directory and give runtime variables precedence.
  const local = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
  const env = validateEnvironment({ ...local, ...process.env });
  if (!env.SENTRY_DSN) return;

  // Load the SDK only after opt-in, before Nest, Express, or HTTP are loaded.
  const sentry: Sentry = require('@sentry/nestjs');
  sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    release: env.SENTRY_RELEASE,
    tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE,
    beforeSendLog: (log) =>
      env.SENTRY_ENABLE_LOGS && log.message === 'API request failed' ? log : null,
    tracePropagationTargets: [],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    beforeBreadcrumb: () => null,
    beforeSend(event) {
      delete event.request;
      delete event.user;
      delete event.extra;
      for (const exception of event.exception?.values ?? []) {
        exception.value = 'Unexpected API exception';
      }
      return event;
    },
  });
  return sentry;
}

const sentry = instrument();

export function reportRequestFailure(error: unknown, requestId: string, status: number) {
  if (!sentry) return;
  const span = sentry.getActiveSpan();
  if (span) sentry.getRootSpan(span).setAttribute('request_id', requestId);
  sentry.withScope((scope) => {
    scope.setTag('request_id', requestId);
    sentry.captureException(
      error instanceof Error ? error : new Error('Unexpected request failure'),
    );
    sentry.logger.error('API request failed', { request_id: requestId, status_code: status });
  });
}
