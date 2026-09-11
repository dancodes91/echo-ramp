import { API_BASE } from './config';

const STORAGE_KEY = 'echo-admin-key';

export function readAdminKey(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  return sessionStorage.getItem(STORAGE_KEY) ?? '';
}

export function writeAdminKey(value: string): void {
  sessionStorage.setItem(STORAGE_KEY, value);
}

export function clearAdminKey(): void {
  sessionStorage.removeItem(STORAGE_KEY);
}

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AdminApiError';
  }
}

export async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = readAdminKey();
  const headers = new Headers(init.headers);
  if (key) {
    headers.set('X-Admin-Key', key);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    detail?: string;
    error_code?: string;
    message?: string;
  };

  if (!response.ok) {
    throw new AdminApiError(
      response.status,
      payload.error_code ?? 'admin_error',
      payload.detail ?? payload.message ?? `Admin API ${response.status}`,
    );
  }

  return payload as T;
}
