import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { INestApplication } from '@nestjs/common';
import { Controller, Get, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { validateEnvironment } from '../src/config';
import { errorRegistry, failureSchema, healthResponse } from '../src/contract';
import { createOpenApi } from '../src/openapi';
import { configure } from '../src/setup';

@Controller('api/test')
class FaultController {
  @Get()
  fail() {
    throw Object.assign(new Error('private diagnostic information'), { status: 400 });
  }
}

describe('HTTP contract', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [FaultController],
    }).compile();
    app = module.createNestApplication();
    configure(app, resolve('missing-dist'), resolve('generated/openapi.json'));
    await app.init();
  });

  afterAll(async () => app?.close());

  it('returns a typed health response without caching', async () => {
    const result = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(healthResponse.parse(result.body).data.status).toBe('ok');
    expect(result.headers['cache-control']).toBe('no-store');
  });

  it.each([
    ['/api/health?check=unknown', 400, 'COMMON.VALIDATION'],
    ['/api/health?check=extended', 422, 'HEALTH.UNSUPPORTED_CHECK'],
    ['/api/missing', 404, 'COMMON.NOT_FOUND'],
  ] as const)('validates %s as JSON', async (path, status, code) => {
    const result = await request(app.getHttpServer()).get(path).accept('html').expect(status);
    expect(failureSchema(code).parse(result.body).error.requestId).toEqual(expect.any(String));
  });

  it('validates the path and JSON envelope for health assertions', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/api/health/basic')
      .set('Content-Type', 'application/json; charset=utf-8')
      .send({ data: { expectedStatus: 'ok' } })
      .expect(200, { success: true, error: null, data: { status: 'ok' } });
    const badPath = await request(server)
      .post('/api/health/unknown')
      .send({ data: { expectedStatus: 'ok' } })
      .expect(400);
    expect(badPath.body.error.details).toEqual([expect.objectContaining({ path: 'path.check' })]);
    const badBody = await request(server)
      .post('/api/health/basic')
      .send({ expectedStatus: 'ok' })
      .expect(400);
    expect(badBody.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'body.data' })]),
    );
    const malformed = await request(server)
      .post('/api/health/basic')
      .type('json')
      .send('{')
      .expect(400);
    expect(failureSchema('COMMON.VALIDATION').parse(malformed.body).error.details).toEqual([
      { path: 'body', message: 'Invalid JSON body' },
    ]);
    expect(malformed.headers['cache-control']).toBe('no-store');
  });

  it('accepts a valid gzip-compressed JSON body', async () => {
    await request(app.getHttpServer())
      .post('/api/health/basic')
      .type('json')
      .set('Content-Encoding', 'gzip')
      .serialize((body) => body)
      .send(gzipSync('{"data":{"expectedStatus":"ok"}}'))
      .expect(200, { success: true, error: null, data: { status: 'ok' } });
  });

  it.each([
    ['invalid gzip', Buffer.from('not gzip')],
    ['truncated gzip', gzipSync('{"data":{"expectedStatus":"ok"}}').subarray(0, -1)],
  ] as const)('returns a validation error for %s', async (_label, body) => {
    const result = await request(app.getHttpServer())
      .post('/api/health/basic')
      .type('json')
      .set('Content-Encoding', 'gzip')
      .serialize((body) => body)
      .send(body)
      .expect(400);
    expect(result.headers['cache-control']).toBe('no-store');
    const failure = failureSchema('COMMON.VALIDATION').parse(result.body);
    expect(result.headers['x-request-id']).toBe(failure.error.requestId);
    expect(failure.error.details).toEqual([{ path: 'body', message: 'Invalid compressed body' }]);
  });

  it('returns HTTP 413 for a JSON body over the parser limit', async () => {
    const body = '{"data":{"expectedStatus":"ok"}}'.padEnd(100 * 1024 + 1);
    const result = await request(app.getHttpServer())
      .post('/api/health/basic')
      .type('json')
      .set('X-Request-Id', 'client-supplied')
      .send(body)
      .expect(413);
    expect(result.headers['x-request-id']).toEqual(result.body.error.requestId);
    expect(result.headers['x-request-id']).not.toBe('client-supplied');
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body).toEqual({
      success: false,
      data: null,
      error: {
        code: 'COMMON.PAYLOAD_TOO_LARGE',
        message: 'Request body is too large',
        requestId: expect.any(String),
      },
    });
  });

  it.each([
    ['Content-Type', 'application/json; charset=iso-8859-1'],
    ['Content-Encoding', 'unsupported'],
  ])('returns HTTP 415 when the body parser rejects %s', async (header, value) => {
    const result = await request(app.getHttpServer())
      .post('/api/health/basic')
      .type('json')
      .set(header, value)
      .send({ data: { expectedStatus: 'ok' } })
      .expect(415);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.headers['x-request-id']).toEqual(result.body.error.requestId);
    expect(result.body).toEqual({
      success: false,
      data: null,
      error: {
        code: 'COMMON.UNSUPPORTED_MEDIA_TYPE',
        message: 'Unsupported request body encoding',
        requestId: expect.any(String),
      },
    });
  });

  it('returns a documented conflict when the assertion fails', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/health/basic')
      .send({ data: { expectedStatus: 'unavailable' } })
      .expect(409);
    expect(result.body.error).toMatchObject({
      code: 'HEALTH.STATUS_MISMATCH',
      details: { expectedStatus: 'unavailable', actualStatus: 'ok' },
    });
  });

  it('uses the registered error status in both HTTP responses and generated OpenAPI', async () => {
    const policy = jest.replaceProperty(errorRegistry['HEALTH.STATUS_MISMATCH'], 'status', 412);
    try {
      const result = await request(app.getHttpServer())
        .post('/api/health/basic')
        .send({ data: { expectedStatus: 'unavailable' } })
        .expect(412);
      expect(result.body.error.code).toBe('HEALTH.STATUS_MISMATCH');
      const document = createOpenApi(app);
      const responses = document.paths['/api/health/{check}'].post.responses;
      expect(responses).not.toHaveProperty('409');
      expect(responses).toHaveProperty('412');
    } finally {
      policy.restore();
    }
  });

  it('hides unexpected exception messages in the HTTP 500 response', async () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    try {
      const result = await request(app.getHttpServer())
        .get('/api/test')
        .set('X-Request-Id', 'client-supplied')
        .expect(500);
      const requestId = result.headers['x-request-id'];
      expect(result.headers['cache-control']).toBe('no-store');
      expect(requestId).toEqual(result.body.error.requestId);
      expect(requestId).not.toBe('client-supplied');
      expect(logged).toHaveBeenCalledWith(
        `Request ${requestId} failed`,
        expect.objectContaining({ message: 'private diagnostic information' }),
      );
      expect(result.body).toEqual({
        success: false,
        data: null,
        error: {
          code: 'COMMON.INTERNAL',
          message: 'Unexpected server error',
          requestId: expect.any(String),
        },
      });
    } finally {
      logged.mockRestore();
    }
  });
});

it('rejects invalid configuration', () => {
  expect(() => validateEnvironment({ PORT: 'not-a-port' })).toThrow();
  expect(() => validateEnvironment({ HOST: '' })).toThrow();
});
