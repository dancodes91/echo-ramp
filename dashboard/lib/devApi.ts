import { API_BASE } from './config';
import type {
  CreateSessionResponse,
  DebugSnapshot,
  SessionDirection,
  SimAction,
  SimulateResponse,
} from './types';

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'content-type': 'application/json', Accept: 'application/json' },
    ...options,
  });
  const text = await response.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    body = { raw: text };
  }
  if (!response.ok) {
    const error = body?.error as { message?: string } | undefined;
    const message =
      error?.message ||
      (typeof body?.detail === 'string' ? body.detail : undefined) ||
      (typeof body?.message === 'string' ? body.message : undefined) ||
      `Request failed (${response.status})`;
    throw new Error(message);
  }
  return body as T;
}

export async function createDevSession(input: {
  direction: SessionDirection;
  amount: string;
  currency: string;
  integrator_user_id?: string;
  account_id?: string;
  source_asset?: string;
  target_asset?: string;
}): Promise<CreateSessionResponse> {
  return api<CreateSessionResponse>('/v1/dev/sessions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchDebug(sessionId: string): Promise<DebugSnapshot> {
  return api<DebugSnapshot>(`/v1/dev/sessions/${sessionId}/debug`);
}

export async function simulateAction(
  sessionId: string,
  action: SimAction,
): Promise<SimulateResponse> {
  return api<SimulateResponse>(`/v1/dev/sessions/${sessionId}/simulate/${action}`, {
    method: 'POST',
    body: '{}',
  });
}
