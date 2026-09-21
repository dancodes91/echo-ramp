export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance?: string;
  error_code: string;
  details?: Record<string, unknown>;
}

const ERROR_BASE_URL = 'https://api.echo.im/errors';

function titleFromCode(code: string): string {
  return code
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly title?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }

  toProblemDetails(instance?: string): ProblemDetails {
    return {
      type: `${ERROR_BASE_URL}/${this.code}`,
      title: this.title ?? titleFromCode(this.code),
      status: this.statusCode,
      detail: this.message,
      instance,
      error_code: this.code,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('not_found', message, 404, 'Not Found', details);
    this.name = 'NotFoundError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super('unauthorized', message, 401, 'Unauthorized');
    this.name = 'UnauthorizedError';
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('conflict', message, 409, 'Conflict', details);
    this.name = 'ConflictError';
  }
}
