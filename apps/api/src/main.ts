import './instrument';
import 'reflect-metadata';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { apiApplicationOptions, configure } from './setup';

async function main() {
  const app = await NestFactory.create(AppModule, apiApplicationOptions);
  const config = app.get(ConfigService);
  const { apiReference } = await import('@scalar/nestjs-api-reference');
  configure(
    app,
    resolve(config.get<string>('WEB_DIST') ?? resolve(__dirname, '../../web/dist')),
    resolve(__dirname, '../generated/openapi.json'),
    apiReference({ url: '/api/openapi.json' }),
  );
  app.enableShutdownHooks();
  await app.listen(config.getOrThrow<number>('PORT'), config.getOrThrow<string>('HOST'));
}

void main();
