import * as Sentry from '@sentry/react';
import { env } from './env';
import type { makeRouter } from './router';

export function initializeSentry(router: ReturnType<typeof makeRouter>) {
  if (!env.VITE_SENTRY_DSN) return;

  // Match the absolute origin as well as the API path. A pathname-only match
  // could match relative URLs without checking the intended destination.
  const origin = window.location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  Sentry.init({
    dsn: env.VITE_SENTRY_DSN,
    environment: env.VITE_SENTRY_ENVIRONMENT ?? import.meta.env.MODE,
    release: env.VITE_SENTRY_RELEASE,
    tracesSampleRate: env.VITE_SENTRY_TRACES_SAMPLE_RATE,
    beforeSendLog: (log) =>
      env.VITE_SENTRY_ENABLE_LOGS && log.message === 'Web operation failed' ? log : null,
    integrations: [Sentry.tanstackRouterBrowserTracingIntegration(router)],
    tracePropagationTargets: [new RegExp(`^${origin}/api(?:[/?#]|$)`)],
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
    beforeSend(event, hint) {
      if (isAbort(hint.originalException)) return null;
      delete event.request;
      delete event.user;
      delete event.extra;
      for (const exception of event.exception?.values ?? []) {
        exception.value = 'Unexpected web application exception';
      }
      return event;
    },
  });
}

function isAbort(error: unknown) {
  return error instanceof Error && error.name === 'AbortError';
}

export function reportUnexpectedError(
  error: unknown,
  operation: 'startup' | 'route' | 'health.check' | 'health.assert',
  failureKind?: 'malformed' | 'network' | 'timeout' | 'server',
) {
  if (isAbort(error)) return;
  const attributes = { operation, ...(failureKind ? { failure_kind: failureKind } : {}) };
  console.warn('Web operation failed', attributes);
  if (!env.VITE_SENTRY_DSN) return;
  Sentry.withScope((scope) => {
    scope.setTag('operation', operation);
    Sentry.captureException(
      error instanceof Error ? error : new Error('Unexpected web application error'),
    );
    Sentry.logger.warn('Web operation failed', attributes);
  });
}
