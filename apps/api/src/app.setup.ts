import { INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { json, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { PrismaErrorFilter } from './common/prisma-errors';

/** Shared by the server and the integration tests. */
export function configureApp(app: INestApplication) {
  app.use(helmet());
  // Statement files need a larger body than every other request. The wrapper keeps Nest from
  // mistaking this for its own JSON parser and then not installing one for other routes.
  const largeBody = json({ limit: '9mb' });
  app.use('/v1/imports', (req: Request, res: Response, next: NextFunction) => largeBody(req, res, next));
  app.setGlobalPrefix('v1');
  app.useGlobalFilters(new PrismaErrorFilter(app.get(HttpAdapterHost).httpAdapter));
  app.enableShutdownHooks();
}
