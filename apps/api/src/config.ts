import { z } from 'zod';

const serverEnvironment = z.object({
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  WEB_DIST: z.string().trim().min(1).optional(),
});

export const validateEnvironment = (input: Record<string, unknown>) =>
  serverEnvironment.parse(input);
