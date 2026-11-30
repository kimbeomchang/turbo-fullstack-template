import '../src/instrument';
import 'reflect-metadata';
import { resolve } from 'node:path';
import { Body, Controller, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { ApiFailure } from '../src/contract';
import { apiApplicationOptions, configure } from '../src/setup';

@Controller('api/telemetry-fixture')
class FaultController {
  @Post(':key')
  async fail(@Body() body: { fault: string; privateValue: string }) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (body.fault === 'registered') throw new ApiFailure('COMMON.INTERNAL', undefined);
    throw new Error(body.privateValue);
  }
}

@Module({ imports: [AppModule], controllers: [FaultController] })
class FixtureModule {}

async function start() {
  const app = await NestFactory.create(FixtureModule, apiApplicationOptions);
  configure(app, resolve('../web/dist'), resolve('generated/openapi.json'));
  await app.listen(Number(process.env.PORT), '127.0.0.1');
}

void start();
