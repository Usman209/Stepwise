import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/** The request id assigned by the logger middleware (also returned in the X-Request-Id header). */
export const RequestId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): string | undefined => {
    return ctx.switchToHttp().getRequest<{ id?: string }>().id;
  },
);
