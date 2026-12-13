import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Inject,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client';
import { AppException } from '../errors/app.exception';
import { ErrorCode, MESSAGES, pickLang } from '../i18n/messages';
import { ERROR_REPORTER, ErrorReporter } from '../observability/error-reporter';

export interface ErrorBody {
  error: { code: ErrorCode; message: string; details?: unknown; requestId?: string };
}

/** Turns every thrown error into: { error: { code, message, details?, requestId } }. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  constructor(@Inject(ERROR_REPORTER) private readonly reporter: ErrorReporter) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { id?: string; user?: { id: string } }>();
    const res = ctx.getResponse<Response>();
    const { status, code, details } = this.classify(exception);

    // Expected domain errors (AppException) are not incidents, even when 5xx (e.g. 501 FEATURE_DISABLED).
    if (status >= 500 && !(exception instanceof AppException)) {
      this.logger.error({ err: exception, requestId: req.id }, 'Unhandled error');
      this.reporter.capture(exception, { requestId: req.id, path: req.path, userId: req.user?.id });
    }

    const lang = pickLang(req.headers['accept-language']);
    const body: ErrorBody = {
      error: { code, message: MESSAGES[code][lang], details, requestId: req.id },
    };
    res.status(status).json(body);
  }

  private classify(e: unknown): { status: number; code: ErrorCode; details?: unknown } {
    if (e instanceof AppException) return { status: e.status, code: e.code, details: e.details };
    if (e instanceof ThrottlerException) return { status: 429, code: 'RATE_LIMITED' };
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') return { status: 409, code: 'CONFLICT' };
      if (e.code === 'P2025') return { status: 404, code: 'NOT_FOUND' };
      if (e.code === 'P2034') return { status: 409, code: 'CONFLICT' }; // serialization failure; safe to retry
    }
    // Errors from the JSON body parser (http-errors), raised before Nest sees the request.
    const parser = (e as { type?: unknown; status?: unknown } | null) ?? {};
    if (parser.type === 'entity.too.large') return { status: 413, code: 'PAYLOAD_TOO_LARGE' };
    if (parser.type === 'entity.parse.failed') return { status: 400, code: 'VALIDATION_FAILED' };
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const resp = e.getResponse();
      if (status === 400 && typeof resp === 'object' && 'validation' in resp) {
        return { status, code: 'VALIDATION_FAILED', details: resp.validation };
      }
      const byStatus: Partial<Record<number, ErrorCode>> = {
        400: 'VALIDATION_FAILED',
        401: 'UNAUTHENTICATED',
        403: 'FORBIDDEN',
        404: 'NOT_FOUND',
        409: 'CONFLICT',
        413: 'PAYLOAD_TOO_LARGE',
        429: 'RATE_LIMITED',
      };
      return {
        status,
        code: byStatus[status] ?? (status >= 500 ? 'INTERNAL' : 'VALIDATION_FAILED'),
      };
    }
    return { status: 500, code: 'INTERNAL' };
  }
}
