import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { constants as zlib } from 'node:zlib';
import type { ArgumentsHost, ExceptionFilter, INestApplication } from '@nestjs/common';
import { Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import type { ErrorCode } from './contract';
import { ApiFailure, failureResponse } from './contract';

const apiPath = /^\/api(?:\/|$)/i;

@Catch()
class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    if (!apiPath.test(request.path)) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      response
        .status(status)
        .type('text')
        .send(status === 404 ? 'Not found' : 'Server error');
      return;
    }

    const requestId = randomUUID();
    let failure: ApiFailure<ErrorCode>;
    if (error instanceof ApiFailure) {
      failure = error;
    } else if (isPayloadTooLarge(error)) {
      failure = new ApiFailure('COMMON.PAYLOAD_TOO_LARGE', undefined);
    } else if (
      isBodyParserError(
        error,
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        'charset.unsupported',
        'encoding.unsupported',
      )
    ) {
      failure = new ApiFailure('COMMON.UNSUPPORTED_MEDIA_TYPE', undefined);
    } else if (error instanceof HttpException && error.getStatus() === 404) {
      failure = new ApiFailure('COMMON.NOT_FOUND', undefined);
    } else if (isInvalidCompressedBody(error)) {
      failure = new ApiFailure('COMMON.VALIDATION', [
        { path: 'body', message: 'Invalid compressed body' },
      ]);
    } else if (error instanceof HttpException && error.getStatus() === 400) {
      failure = new ApiFailure('COMMON.VALIDATION', [
        { path: 'body', message: 'Invalid JSON body' },
      ]);
    } else {
      this.logger.error(`Request ${requestId} failed`, error);
      failure = new ApiFailure('COMMON.INTERNAL', undefined);
    }
    const { status, body } = failureResponse(failure, requestId);
    response
      .set('Cache-Control', 'no-store')
      .set('X-Request-Id', requestId)
      .status(status)
      .json(body);
  }
}

function isPayloadTooLarge(error: unknown): boolean {
  if (error instanceof HttpException) {
    return error.getStatus() === HttpStatus.PAYLOAD_TOO_LARGE;
  }
  return isBodyParserError(error, HttpStatus.PAYLOAD_TOO_LARGE, 'entity.too.large');
}

// Nest passes these Express body-parser errors through as-is.
function isBodyParserError(error: unknown, status: HttpStatus, ...types: string[]): boolean {
  return (
    error instanceof Error &&
    'status' in error &&
    error.status === status &&
    'type' in error &&
    typeof error.type === 'string' &&
    types.includes(error.type)
  );
}

// Express wraps malformed gzip and deflate data as 400 and preserves the zlib error fields.
function isInvalidCompressedBody(error: unknown): boolean {
  return (
    error instanceof Error &&
    'status' in error &&
    error.status === HttpStatus.BAD_REQUEST &&
    'statusCode' in error &&
    error.statusCode === HttpStatus.BAD_REQUEST &&
    'expose' in error &&
    error.expose === true &&
    'code' in error &&
    'errno' in error &&
    ((error.code === 'Z_DATA_ERROR' && error.errno === zlib.Z_DATA_ERROR) ||
      (error.code === 'Z_BUF_ERROR' && error.errno === zlib.Z_BUF_ERROR))
  );
}

export function configure(
  app: INestApplication,
  webDist: string,
  specPath: string,
  docs?: express.RequestHandler,
) {
  app.useGlobalFilters(new ApiExceptionFilter());
  const server: express.Express = app.getHttpAdapter().getInstance();
  if (docs) server.get('/api/docs', docs);
  server.get('/api/openapi.json', (_request, response) => response.sendFile(specPath));
  const staticFiles = express.static(webDist, { index: false });
  server.use((request: Request, response: Response, next: NextFunction) => {
    if (apiPath.test(request.path)) return next();
    return staticFiles(request, response, next);
  });
  const index = resolve(webDist, 'index.html');
  server.get(/.*/, (request, response, next) => {
    if (apiPath.test(request.path) || /\.[^/]+$/.test(request.path) || !existsSync(index))
      return next();
    if (!request.accepts('html')) return next();
    return response.set('Cache-Control', 'no-cache').sendFile(index);
  });
}
