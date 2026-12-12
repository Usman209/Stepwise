import { BadRequestException, ValidationError, ValidationPipe } from '@nestjs/common';

function flatten(errors: ValidationError[], parent = ''): { field: string; issues: string[] }[] {
  return errors.flatMap((err) => {
    const field = parent ? `${parent}.${err.property}` : err.property;
    const own = err.constraints ? [{ field, issues: Object.keys(err.constraints) }] : [];
    return [...own, ...flatten(err.children ?? [], field)];
  });
}

/**
 * Strict validation: unknown fields are rejected, payloads are transformed into DTO classes.
 * Issues are returned as constraint names (e.g. "isEmail"), which the client can translate.
 */
export const appValidationPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: false },
  stopAtFirstError: false,
  exceptionFactory: (errors) => new BadRequestException({ validation: flatten(errors) }),
});
