import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

import { AppError, type ProblemDetails } from '../errors/app.error.js';
import { ValidationError } from '../errors/validation.error.js';

export type { ProblemDetails };

export function sendProblem(
  reply: FastifyReply,
  opts: {
    code: string;
    title: string;
    status: number;
    detail: string;
    instance?: string;
    details?: Record<string, unknown>;
  },
): void {
  const body: ProblemDetails = {
    type: `https://api.echo.im/errors/${opts.code}`,
    title: opts.title,
    status: opts.status,
    detail: opts.detail,
    error_code: opts.code,
    ...(opts.instance ? { instance: opts.instance } : {}),
    ...(opts.details ? { details: opts.details } : {}),
  };
  reply.status(opts.status).send(body);
}

function instanceFromRequest(request: FastifyRequest): string {
  return request.url.split('?')[0] ?? request.url;
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    const instance = instanceFromRequest(request);

    if (error instanceof AppError) {
      return reply.status(error.statusCode).send(error.toProblemDetails(instance));
    }

    if (error instanceof ZodError) {
      const validationError = new ValidationError(
        error.errors[0]?.message ?? 'Invalid request',
        { issues: error.errors },
      );
      return reply.status(400).send(validationError.toProblemDetails(instance));
    }

    if ((error as FastifyError).validation) {
      return sendProblem(reply, {
        code: 'validation_error',
        title: 'Validation Error',
        status: 400,
        detail: error.message,
        instance,
      });
    }

    request.log.error({ err: error }, 'Unhandled error');

    return sendProblem(reply, {
      code: 'internal_error',
      title: 'Internal Server Error',
      status: 500,
      detail:
        process.env.NODE_ENV === 'production'
          ? 'An unexpected error occurred'
          : error.message,
      instance,
    });
  });
}
