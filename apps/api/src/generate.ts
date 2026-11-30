import 'reflect-metadata';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { createOpenApi } from './openapi';

async function generate() {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  try {
    const output = resolve(__dirname, '../generated');
    mkdirSync(output, { recursive: true });
    writeFileSync(
      resolve(output, 'openapi.json'),
      `${JSON.stringify(createOpenApi(app), null, 2)}\n`,
    );
  } finally {
    await app.close();
  }
}

void generate();
