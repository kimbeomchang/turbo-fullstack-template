import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ArgumentsHost, ExceptionFilter, INestApplication } from '@nestjs/common';
import { Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import type { ErrorCode } from './contract';
import { ApiFailure, failureResponse } from './contract';
import { reportRequestFailure } from './instrument';

const apiPath = /^\/api(?:\/|$)/i;

// configure registers the parsers explicitly so it can handle their errors at the source.
export const apiApplicationOptions = { bodyParser: false };

@Catch()
class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    if (!apiPath.test(request.path)) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      if (status >= 500) {
        const requestId = randomUUID();
        this.logger.error(`Request ${requestId} failed (HTTP ${status})`);
        reportRequestFailure(error, requestId, status);
      }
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
    } else if (
      error instanceof HttpException &&
      error.getStatus() === HttpStatus.PAYLOAD_TOO_LARGE
    ) {
      failure = new ApiFailure('COMMON.PAYLOAD_TOO_LARGE', undefined);
    } else if (error instanceof HttpException && error.getStatus() === 404) {
      failure = new ApiFailure('COMMON.NOT_FOUND', undefined);
    } else if (error instanceof HttpException && error.getStatus() === 400) {
      failure = new ApiFailure('COMMON.VALIDATION', [
        { path: 'body', message: 'Invalid JSON body' },
      ]);
    } else {
      failure = new ApiFailure('COMMON.INTERNAL', undefined);
    }
    const { status, body } = failureResponse(failure, requestId);
    if (status >= 500) {
      this.logger.error(`Request ${requestId} failed (HTTP ${status})`);
      if (!(error instanceof HttpException) || error.getStatus() >= 500) {
        reportRequestFailure(error, requestId, status);
      }
    }
    response
      .set('Cache-Control', 'no-store')
      .set('X-Request-Id', requestId)
      .status(status)
      .json(body);
  }
}

function handleApiParserErrors(parser: express.RequestHandler): express.RequestHandler {
  return (request, response, next) => {
    parser(request, response, (error: unknown) => {
      if (!apiPath.test(request.path) || !(error instanceof Error) || !('status' in error)) {
        return next(error);
      }
      switch (error.status) {
        case HttpStatus.BAD_REQUEST: {
          const encoding = request.header('Content-Encoding')?.toLowerCase();
          const message =
            error instanceof SyntaxError
              ? 'Invalid JSON body'
              : encoding && encoding !== 'identity'
                ? 'Invalid compressed body'
                : 'Invalid request body';
          return next(new ApiFailure('COMMON.VALIDATION', [{ path: 'body', message }]));
        }
        case HttpStatus.PAYLOAD_TOO_LARGE:
          return next(new ApiFailure('COMMON.PAYLOAD_TOO_LARGE', undefined));
        case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
          return next(new ApiFailure('COMMON.UNSUPPORTED_MEDIA_TYPE', undefined));
        default:
          return next(error);
      }
    });
  };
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

  server.use(handleApiParserErrors(express.json()));
  server.use(handleApiParserErrors(express.urlencoded({ extended: true })));
}
