import { INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import helmet from 'helmet';
import { PrismaErrorFilter } from './common/prisma-errors';

/** Shared by the server and the integration tests. */
export function configureApp(app: INestApplication) {
  app.use(helmet());
  app.setGlobalPrefix('v1');
  app.useGlobalFilters(new PrismaErrorFilter(app.get(HttpAdapterHost).httpAdapter));
  app.enableShutdownHooks();
}
