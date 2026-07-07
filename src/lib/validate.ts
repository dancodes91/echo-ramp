import type { z } from 'zod';

import { ValidationError } from '../errors/validation.error.js';

export function parseBody<T>(schema: z.ZodSchema<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ValidationError(result.error.errors[0]?.message ?? 'Invalid request body', {
      issues: result.error.errors,
    });
  }
  return result.data;
}

export function parseParams<T>(schema: z.ZodSchema<T>, params: unknown): T {
  const result = schema.safeParse(params);
  if (!result.success) {
    throw new ValidationError(result.error.errors[0]?.message ?? 'Invalid path parameters', {
      issues: result.error.errors,
    });
  }
  return result.data;
}

export function parseQuery<T>(schema: z.ZodSchema<T>, query: unknown): T {
  const result = schema.safeParse(query);
  if (!result.success) {
    throw new ValidationError(result.error.errors[0]?.message ?? 'Invalid query parameters', {
      issues: result.error.errors,
    });
  }
  return result.data;
}
