import { API_BASE } from './config';

export interface CognitoAuthConfig {
  client_id: string | null;
  user_pool_id: string | null;
  region: string;
  configured: boolean;
}

export interface AuthSessionResult {
  client_token: string;
  session_id: string;
  user_id: string;
}

export async function fetchAuthConfig(): Promise<CognitoAuthConfig> {
  const response = await fetch(`${API_BASE}/v1/client/auth/config`);
  if (!response.ok) {
    throw new Error(`Auth config failed (${response.status})`);
  }
  return response.json() as Promise<CognitoAuthConfig>;
}

export async function exchangeCognitoSession(idToken: string): Promise<AuthSessionResult> {
  const response = await fetch(`${API_BASE}/v1/client/auth/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id_token: idToken }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Auth exchange failed (${response.status})`);
  }
  return response.json() as Promise<AuthSessionResult>;
}

export async function logoutClientSession(clientToken: string): Promise<void> {
  await fetch(`${API_BASE}/v1/client/auth/logout`, {
    method: 'POST',
    headers: { authorization: `Bearer ${clientToken}` },
  });
}

export async function createOnRampClientSession(
  clientToken: string,
  options?: { accountId?: string; direction?: 'on_ramp' | 'off_ramp' },
): Promise<AuthSessionResult> {
  const response = await fetch(`${API_BASE}/v1/client/auth/on-ramp-session`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${clientToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      ...(options?.accountId ? { account_id: options.accountId } : {}),
      direction: options?.direction ?? 'on_ramp',
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `On-ramp session failed (${response.status})`);
  }
  return response.json() as Promise<AuthSessionResult>;
}
