import { queryOptions } from '@tanstack/react-query';
import { ZodError } from 'zod';
import type { getHealthResponse } from './generated/health';
import { getGetHealthQueryOptions, getHealth } from './generated/health';
import type { GetHealthParams } from './generated/schemas';
import { GetHealth400, GetHealth422, GetHealth500 } from './generated/schemas';

type FailedResponse = Exclude<getHealthResponse, { status: 200 }>;

export class HealthHttpError extends Error {
  constructor(readonly response: FailedResponse) {
    super(response.data.error.message);
  }
}

export class HealthTransportError extends Error {
  constructor(
    readonly kind: 'malformed' | 'network' | 'timeout',
    cause?: unknown,
  ) {
    super(
      {
        malformed: 'The API returned an invalid response.',
        network: 'The API could not be reached.',
        timeout: 'The API request timed out.',
      }[kind],
      { cause },
    );
  }
}

export async function fetchHealth(
  params?: GetHealthParams,
  signal?: AbortSignal,
  timeoutMs = 5000,
): Promise<getHealthResponse> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await getHealth(params, {
      signal: combined,
      headers: { Accept: 'application/json' },
      fetch: async (url, init) => {
        const result = await fetch(url, init);
        if (!result.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
          throw new HealthTransportError('malformed');
        }
        return result;
      },
    });
    switch (response.status) {
      case 200:
        return response;
      case 400:
        return { ...response, data: GetHealth400.parse(response.data) };
      case 422:
        return { ...response, data: GetHealth422.parse(response.data) };
      case 500:
        return { ...response, data: GetHealth500.parse(response.data) };
      default:
        throw new HealthTransportError('malformed');
    }
  } catch (error) {
    if (signal?.aborted && combined.reason === signal.reason) throw signal.reason;
    if (timeout.aborted) throw new HealthTransportError('timeout', error);
    if (error instanceof HealthTransportError) throw error;
    if (error instanceof SyntaxError || error instanceof ZodError) {
      throw new HealthTransportError('malformed', error);
    }
    throw new HealthTransportError('network', error);
  }
}

export function healthOptions(params?: GetHealthParams) {
  return queryOptions({
    queryKey: getGetHealthQueryOptions(params).queryKey,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetchHealth(params, signal);
      if (response.status !== 200) throw new HealthHttpError(response);
      return response.data.data;
    },
  });
}
