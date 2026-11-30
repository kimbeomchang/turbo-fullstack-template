import { mutationOptions, queryOptions } from '@tanstack/react-query';
import type { ZodType } from 'zod';
import { ZodError } from 'zod';
import type {
  AssertHealthMutationVariables,
  assertHealthResponse,
  getHealthResponse,
} from './generated/health';
import {
  assertHealth,
  getAssertHealthMutationKey,
  getGetHealthQueryKey,
  getHealth,
} from './generated/health';
import type { CallOptions } from './generated/runtime';
import type { GetHealthParams } from './generated/schemas';
import {
  AssertHealth400,
  AssertHealth409,
  AssertHealth413,
  AssertHealth415,
  AssertHealth422,
  AssertHealth500,
  GetHealth400,
  GetHealth413,
  GetHealth415,
  GetHealth422,
  GetHealth500,
} from './generated/schemas';
import { reportUnexpectedError } from './observability';

type JsonResponse = { status: number; data: unknown };
type ErrorSchemas<Response extends JsonResponse> = {
  [Status in Exclude<Response['status'], 200>]: ZodType<
    Extract<Response, { status: Status }>['data']
  >;
};
type FailedHealthResponse = Exclude<getHealthResponse | assertHealthResponse, { status: 200 }>;

const healthErrors = {
  400: GetHealth400,
  413: GetHealth413,
  415: GetHealth415,
  422: GetHealth422,
  500: GetHealth500,
} satisfies ErrorSchemas<getHealthResponse>;

const assertionErrors = {
  400: AssertHealth400,
  409: AssertHealth409,
  413: AssertHealth413,
  415: AssertHealth415,
  422: AssertHealth422,
  500: AssertHealth500,
} satisfies ErrorSchemas<assertHealthResponse>;

export class HealthHttpError<Response extends FailedHealthResponse> extends Error {
  constructor(readonly response: Response) {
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

async function requestHealth<Response extends JsonResponse>(
  request: (options: CallOptions) => Promise<Response>,
  errorSchemas: Record<number, ZodType | undefined>,
  signal?: AbortSignal,
  timeoutMs = 5000,
): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await request({
      signal: combined,
      headers: { Accept: 'application/json' },
      fetch: async (url, init) => {
        const result = await fetch(url, init);
        const mediaType = result.headers.get('content-type')?.split(';', 1)[0]?.trim();
        if (mediaType?.toLowerCase() !== 'application/json') {
          throw new HealthTransportError('malformed');
        }
        return result;
      },
    });
    // Orval validates successful bodies. Check the exact status and its error schema here.
    if (response.status !== 200) {
      const schema = errorSchemas[response.status];
      if (!schema) throw new HealthTransportError('malformed');
      schema.parse(response.data);
    }
    return response;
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

export function fetchHealth(params?: GetHealthParams, signal?: AbortSignal, timeoutMs?: number) {
  return requestHealth((options) => getHealth(params, options), healthErrors, signal, timeoutMs);
}

export function fetchHealthAssertion(
  { check, data }: AssertHealthMutationVariables,
  signal?: AbortSignal,
  timeoutMs?: number,
) {
  return requestHealth(
    (options) => assertHealth(check, data, options),
    assertionErrors,
    signal,
    timeoutMs,
  );
}

async function requireHealthSuccess<Response extends getHealthResponse | assertHealthResponse>(
  request: Promise<Response>,
  operation: 'health.check' | 'health.assert',
): Promise<Extract<Response, { status: 200 }>> {
  try {
    const response = await request;
    if (response.status !== 200) throw new HealthHttpError(response);
    return response as Extract<Response, { status: 200 }>;
  } catch (error) {
    if (error instanceof HealthTransportError) {
      reportUnexpectedError(error, operation, error.kind);
    } else if (error instanceof HealthHttpError && error.response.status >= 500) {
      reportUnexpectedError(error, operation, 'server');
    }
    throw error;
  }
}

export function healthOptions(params?: GetHealthParams) {
  return queryOptions({
    queryKey: ['validated-health', ...getGetHealthQueryKey(params)],
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      requireHealthSuccess(fetchHealth(params, signal), 'health.check'),
    select: (response) => response.data.data,
  });
}

type AssertionSuccess = Extract<assertHealthResponse, { status: 200 }>;
type AssertionError =
  | HealthHttpError<Exclude<assertHealthResponse, { status: 200 }>>
  | HealthTransportError;
type AssertionCallbacks = Pick<
  ReturnType<
    typeof mutationOptions<AssertionSuccess, AssertionError, AssertHealthMutationVariables>
  >,
  'onError' | 'onSuccess'
>;

export function healthAssertionOptions(callbacks?: AssertionCallbacks) {
  return mutationOptions<AssertionSuccess, AssertionError, AssertHealthMutationVariables>({
    ...callbacks,
    mutationKey: getAssertHealthMutationKey(),
    retry: false,
    mutationFn: (variables) =>
      requireHealthSuccess(fetchHealthAssertion(variables), 'health.assert'),
  });
}
