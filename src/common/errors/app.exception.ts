import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from '../i18n/messages';

/** Domain error with a stable machine-readable code. Message text is localized by the filter. */
export class AppException extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: HttpStatus,
    readonly details?: Record<string, unknown> | unknown[],
  ) {
    super(code);
  }

  static notFound(details?: Record<string, unknown>) {
    return new AppException('NOT_FOUND', HttpStatus.NOT_FOUND, details);
  }
  static forbidden(details?: Record<string, unknown>) {
    return new AppException('FORBIDDEN', HttpStatus.FORBIDDEN, details);
  }
  static unauthenticated(code: ErrorCode = 'UNAUTHENTICATED') {
    return new AppException(code, HttpStatus.UNAUTHORIZED);
  }
}
