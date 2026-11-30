import { assertHealth, getHealth } from '../src/generated/health';
import { HealthTransportError, healthAssertionOptions } from '../src/health';

export async function checkContract() {
  // @ts-expect-error The request only accepts the documented query values.
  await getHealth({ check: 'unsupported' });
  const result = await getHealth({ check: 'extended' });
  if (result.status === 200) {
    const ok: 'ok' = result.data.data.status;
    return ok;
  }
  if (result.status === 400) {
    // @ts-expect-error HTTP 400 has validation issues rather than a check property.
    return result.data.error.details.check;
  }
  const error = result.data.error;
  if (error.code === 'HEALTH.UNSUPPORTED_CHECK') {
    const check: string = error.details.check;
    return check;
  }
  // @ts-expect-error Internal failures expose no details.
  return error.details;
}

export async function checkAssertionContract() {
  // @ts-expect-error The path only accepts the documented check values.
  await assertHealth('unsupported', { data: { expectedStatus: 'ok' } });
  // @ts-expect-error JSON request bodies require the data envelope.
  await assertHealth('basic', { expectedStatus: 'ok' });
  // @ts-expect-error The string literal must match a documented expected status.
  await assertHealth('basic', { data: { expectedStatus: 'healthy' } });
  const result = await assertHealth('basic', { data: { expectedStatus: 'unavailable' } });
  if (result.status === 409) {
    const code: 'HEALTH.STATUS_MISMATCH' = result.data.error.code;
    return code;
  }
  if (result.status === 415) {
    const code: 'COMMON.UNSUPPORTED_MEDIA_TYPE' = result.data.error.code;
    // @ts-expect-error An encoding rejection exposes no details.
    result.data.error.details;
    return code;
  }
  if (result.status === 413) {
    const code: 'COMMON.PAYLOAD_TOO_LARGE' = result.data.error.code;
    // @ts-expect-error A size rejection exposes no details.
    result.data.error.details;
    return code;
  }
}

export function checkAssertionCallbacks() {
  return healthAssertionOptions({
    onSuccess(result) {
      const status: 200 = result.status;
      return status;
    },
    onError(error) {
      if (error instanceof HealthTransportError) return error.kind;
      if (error.response.status === 409) {
        const code: 'HEALTH.STATUS_MISMATCH' = error.response.data.error.code;
        const expected: 'ok' | 'unavailable' = error.response.data.error.details.expectedStatus;
        return { code, expected };
      }
      const failure = error.response.data.error;
      if (failure.code === 'HEALTH.UNSUPPORTED_CHECK') {
        const check: string = failure.details.check;
        // @ts-expect-error An unsupported check does not carry a status assertion.
        return { check, expected: failure.details.expectedStatus };
      }
    },
  });
}
