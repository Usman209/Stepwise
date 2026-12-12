import { INestApplication, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppConfig } from './config/app-config.service';
import { appValidationPipe } from './common/validation/validation.pipe';

/** Shared by main.ts and e2e tests so tests run the exact production pipeline. */
export function configureApp(app: NestExpressApplication): INestApplication {
  const config = app.get(AppConfig);

  app.useLogger(app.get(Logger));
  if (config.isProd) app.set('trust proxy', 1); // behind one reverse proxy: real client IP for rate limits
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(compression({ threshold: 1024 })); // gzip responses over 1 KB (low-bandwidth users)
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '100kb' });
  app.enableCors({
    origin: config.corsOrigins.length ? config.corsOrigins : false,
    credentials: false,
    exposedHeaders: ['X-Request-Id'],
  });

  app.setGlobalPrefix('api', { exclude: [] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(appValidationPipe);
  app.enableShutdownHooks();

  const doc = new DocumentBuilder()
    .setTitle('Stepwise API')
    .setDescription(
      'Project-based learning platform. Errors: { error: { code, message, details?, requestId } }',
    )
    .setVersion('1')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, doc), {
    jsonDocumentUrl: 'api/docs-json',
  });
  return app;
}
