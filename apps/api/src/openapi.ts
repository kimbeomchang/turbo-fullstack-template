import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { z } from 'zod';
import type { ErrorCode } from './contract';
import {
  errorRegistry,
  failureSchema,
  healthAssertion,
  healthPath,
  healthQuery,
  healthResponse,
} from './contract';

function jsonContent(schema: z.ZodType) {
  return { 'application/json': { schema: z.toJSONSchema(schema, { target: 'openapi-3.0' }) } };
}

function response(description: string, schema: z.ZodType) {
  return { description, content: jsonContent(schema) };
}

function healthResponses(...extraCodes: ErrorCode[]) {
  const codes: ErrorCode[] = [
    'COMMON.VALIDATION',
    'HEALTH.UNSUPPORTED_CHECK',
    'COMMON.INTERNAL',
    ...extraCodes,
  ];
  const responses: Record<number, ReturnType<typeof response>> = {
    200: response('Service is healthy', healthResponse),
  };
  for (const code of codes) {
    const { status, message } = errorRegistry[code];
    if (responses[status])
      throw new Error(`Duplicate health response status ${status} for ${code}`);
    responses[status] = response(message, failureSchema(code));
  }
  return responses;
}

export function createOpenApi(app: INestApplication) {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('Fullstack Template API').setVersion('1.0.0').build(),
    { operationIdFactory: (_controller, method) => method },
  );
  const health = document.paths['/api/health']?.get;
  const assertion = document.paths['/api/health/{check}']?.post;
  if (!health || !assertion) throw new Error('Health operations missing');

  const paths = {
    ...document.paths,
    '/api/health': {
      get: {
        ...health,
        summary: 'Read service health',
        parameters: [
          {
            name: 'check',
            in: 'query',
            required: false,
            schema: z.toJSONSchema(healthQuery.shape.check, { target: 'openapi-3.0' }),
          },
        ],
        responses: healthResponses(),
      },
    },
    '/api/health/{check}': {
      post: {
        ...assertion,
        summary: 'Assert an expected health status',
        parameters: [
          {
            name: 'check',
            in: 'path',
            required: true,
            schema: z.toJSONSchema(healthPath.shape.check, { target: 'openapi-3.0' }),
          },
        ],
        requestBody: { required: true, content: jsonContent(healthAssertion) },
        responses: healthResponses('HEALTH.STATUS_MISMATCH'),
      },
    },
  };
  return { ...document, paths };
}
