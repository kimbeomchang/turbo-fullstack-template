import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Controller, Get } from '@nestjs/common';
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
    throw new Error('private diagnostic information');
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
    expect(malformed.body.error.code).toBe('COMMON.VALIDATION');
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
    app.useLogger(false);
    const result = await request(app.getHttpServer()).get('/api/test').expect(500);
    expect(result.body).toEqual({
      success: false,
      data: null,
      error: {
        code: 'COMMON.INTERNAL',
        message: 'Unexpected server error',
        requestId: expect.any(String),
      },
    });
  });
});

it('rejects invalid configuration', () => {
  expect(() => validateEnvironment({ PORT: 'not-a-port' })).toThrow();
  expect(() => validateEnvironment({ HOST: '' })).toThrow();
});
