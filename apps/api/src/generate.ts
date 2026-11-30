import 'reflect-metadata';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { z } from 'zod';
import { AppModule } from './app.module';
import {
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

const healthResponses = {
  200: response('Service is healthy', healthResponse),
  400: response('Request validation failed', failureSchema('COMMON.VALIDATION')),
  422: response('Unsupported health check', failureSchema('HEALTH.UNSUPPORTED_CHECK')),
  500: response('Unexpected server error', failureSchema('COMMON.INTERNAL')),
};

async function generate() {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  try {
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
          responses: healthResponses,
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
          responses: {
            ...healthResponses,
            409: response(
              'Health status differs from expected',
              failureSchema('HEALTH.STATUS_MISMATCH'),
            ),
          },
        },
      },
    };
    const output = resolve(__dirname, '../generated');
    mkdirSync(output, { recursive: true });
    writeFileSync(
      resolve(output, 'openapi.json'),
      `${JSON.stringify({ ...document, paths }, null, 2)}\n`,
    );
  } finally {
    await app.close();
  }
}

void generate();
