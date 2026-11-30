import { z } from 'zod';

export const health = z.object({ status: z.literal('ok') });
export const healthResponse = z.object({ success: z.literal(true), error: z.null(), data: health });
const check = z.enum(['basic', 'extended']);
const expectedStatus = z.enum(['ok', 'unavailable']);
export const healthQuery = z.strictObject({ check: check.default('basic') });
export const healthPath = z.strictObject({ check });
export const healthAssertion = z.strictObject({
  data: z.strictObject({ expectedStatus }),
});

const issue = z.object({ path: z.string(), message: z.string() });
const codes = {
  'COMMON.VALIDATION': { status: 400, message: 'Invalid request', details: z.array(issue) },
  'COMMON.NOT_FOUND': { status: 404, message: 'API route not found', details: z.undefined() },
  'COMMON.INTERNAL': { status: 500, message: 'Unexpected server error', details: z.undefined() },
  'HEALTH.UNSUPPORTED_CHECK': {
    status: 422,
    message: 'Unsupported health check',
    details: z.object({ check: z.string() }),
  },
  'HEALTH.STATUS_MISMATCH': {
    status: 409,
    message: 'Health status did not match the assertion',
    details: z.object({ expectedStatus, actualStatus: health.shape.status }),
  },
} as const;

export type ErrorCode = keyof typeof codes;
export function failureSchema<C extends ErrorCode>(code: C) {
  const details = codes[code].details;
  return z.object({
    success: z.literal(false),
    error: z.object({
      code: z.literal(code),
      message: z.string(),
      requestId: z.string(),
      ...(details instanceof z.ZodUndefined ? {} : { details }),
    }),
    data: z.null(),
  });
}
type Details<C extends ErrorCode> = z.input<(typeof codes)[C]['details']>;

export class ApiFailure<C extends ErrorCode> extends Error {
  constructor(
    readonly code: C,
    readonly details: Details<C>,
  ) {
    super(codes[code].message);
  }
}

export function failureResponse(error: ApiFailure<ErrorCode>, requestId: string) {
  const { status, message } = codes[error.code];
  return {
    status,
    body: {
      success: false,
      error: { code: error.code, message, requestId, details: error.details },
      data: null,
    },
  };
}

export function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  source: 'query' | 'path' | 'body',
): z.output<Schema> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ApiFailure(
    'COMMON.VALIDATION',
    parsed.error.issues.map((issue) => ({
      path: [source, ...issue.path].join('.'),
      message: issue.message,
    })),
  );
}
