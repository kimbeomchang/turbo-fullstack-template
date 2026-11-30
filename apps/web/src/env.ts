import { createEnv } from '@t3-oss/env-core';
import { z } from 'zod';

export function publicEnvironment(
  runtimeEnv: Record<string, string | number | boolean | undefined>,
) {
  return createEnv({
    clientPrefix: 'VITE_',
    client: { VITE_APP_NAME: z.string().trim().min(1).optional() },
    runtimeEnv: { VITE_APP_NAME: runtimeEnv.VITE_APP_NAME },
  });
}

export const env = publicEnvironment(import.meta.env);
