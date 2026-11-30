import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { z } from 'zod';
import { validateEnvironment } from './config';
import {
  ApiFailure,
  healthAssertion,
  healthPath,
  healthQuery,
  healthResponse,
  parseInput,
} from './contract';

function checkHealth(check: z.output<typeof healthPath>['check']) {
  if (check === 'extended') throw new ApiFailure('HEALTH.UNSUPPORTED_CHECK', { check });
  return healthResponse.parse({ success: true, error: null, data: { status: 'ok' } });
}

@Controller('api')
export class HealthController {
  @Get('health')
  @Header('Cache-Control', 'no-store')
  getHealth(@Query() query: unknown) {
    return checkHealth(parseInput(healthQuery, query, 'query').check);
  }

  @Post('health/:check')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  assertHealth(@Param() path: unknown, @Body() body: unknown) {
    const { check } = parseInput(healthPath, path, 'path');
    const {
      data: { expectedStatus },
    } = parseInput(healthAssertion, body, 'body');
    const response = checkHealth(check);
    if (response.data.status !== expectedStatus) {
      throw new ApiFailure('HEALTH.STATUS_MISMATCH', {
        expectedStatus,
        actualStatus: response.data.status,
      });
    }
    return response;
  }
}

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment, cache: true })],
  controllers: [HealthController],
})
export class AppModule {}
