import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { validateEnvironment } from './config';

type Sentry = typeof import('@sentry/nestjs');

const privateSpanAttributes = new Set([
  'client.address',
  'server.address',
  'network.local.address',
  'network.peer.address',
  'http.response.status_text',
  'http.target',
  'http.url',
  'sentry.segment.name',
]);
const privateSpanPrefixes = [
  'url.',
  'http.request.header.',
  'http.response.header.',
  'user.',
  'user_agent.',
];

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
    beforeSendSpan(span) {
      const { attributes } = span;
      // Raw URL attributes can include identifiers even with query collection off.
      for (const key of Object.keys(attributes)) {
        if (
          privateSpanAttributes.has(key) ||
          privateSpanPrefixes.some((prefix) => key.startsWith(prefix))
        ) {
          delete attributes[key];
        }
      }
      if (attributes['sentry.op'] === 'http.server') {
        const route = attributes['http.route'];
        const method = attributes['http.request.method'];
        const methodName = typeof method === 'string' ? method : 'HTTP';
        const routeName = typeof route === 'string' ? route : '(unmatched)';
        span.name = `${methodName} ${routeName}`;
        attributes['sentry.segment.name'] = span.name;
      }
      return span;
    },
    beforeSend(event) {
      delete event.request;
      delete event.user;
      delete event.extra;
      delete event.breadcrumbs;
      delete event.message;
      delete event.transaction;
      delete event.contexts?.trace?.data;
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
