import type { EditError, Result } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly error: EditError,
  ) {
    super(error.message);
  }
}
export function invalid(message: string, status = 400) {
  return new HttpError(status, { code: 'INVALID_INPUT', message });
}
export function missing(message: string) {
  return new HttpError(404, { code: 'NOT_FOUND', message });
}
export function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  throw new HttpError(result.error.code === 'STALE_REVISION' ? 409 : 422, result.error);
}

export function registerErrors(app: FastifyInstance) {
  app.setNotFoundHandler(() => {
    throw missing('Route not found.');
  });
  app.setErrorHandler((cause, _request, reply) => {
    if (cause instanceof HttpError) return reply.code(cause.statusCode).send({ error: cause.error });
    if (cause instanceof ZodError) {
      const issue = cause.issues[0];
      return reply.code(400).send({
        error: { code: 'INVALID_INPUT', message: issue?.message ?? 'Invalid request.', path: issue?.path },
      });
    }
    const status = cause instanceof Error && 'statusCode' in cause ? Number(cause.statusCode) : 500;
    if (status >= 400 && status < 500) {
      return reply.code(status).send({
        error: {
          code: 'INVALID_INPUT',
          message: status === 413 ? 'Request body too large.' : 'Invalid request.',
        },
      });
    }
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'Server operation failed.' } });
  });
}
