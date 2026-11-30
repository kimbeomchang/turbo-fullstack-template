import { getGetHealthMockHandler200, getGetHealthMockHandler500 } from '../generated/health.msw';

export const healthy = { success: true, error: null, data: { status: 'ok' } } as const;
export const unavailable = {
  success: false,
  error: {
    code: 'COMMON.INTERNAL',
    message: 'Unexpected server error',
    requestId: 'mock-health-500',
  },
  data: null,
} as const;

export const healthSuccess = () => getGetHealthMockHandler200(healthy);
export const healthFailure = () => getGetHealthMockHandler500(unavailable);
export const handlers = [healthSuccess()];
