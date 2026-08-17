import { API_BASE } from './config';

export interface PlatformAccount {
  account_id: string;
  type: string;
  display_name: string;
  role: string;
  status: string;
  active?: boolean;
}

export interface PlatformWallet {
  id: string;
  address: string;
  chain: string;
  asset: string;
  status: string;
}

export interface PlatformBankLink {
  id: string;
  provider: string;
  masked_account_number: string | null;
  institution_name: string | null;
  status: string;
}

export interface PlatformTransfer {
  transfer_id: string;
  session_id: string;
  source_wallet_id: string;
  destination_wallet_id: string;
  asset: string;
  amount: string;
  tx_hash: string | null;
  status: string;
}

async function clientApi<T>(token: string, path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body) {
    headers['content-type'] = 'application/json';
    headers['Idempotency-Key'] = crypto.randomUUID();
  }
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const text = await response.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    body = { raw: text };
  }
  if (!response.ok) {
    const detail =
      (typeof body?.detail === 'string' && body.detail) ||
      (typeof body?.message === 'string' && body.message) ||
      `Request failed (${response.status})`;
    throw new Error(detail);
  }
  return body as T;
}

export function listPlatformAccounts(token: string) {
  return clientApi<{ accounts: PlatformAccount[] }>(token, '/v1/client/accounts');
}

export function switchPlatformAccount(token: string, accountId: string) {
  return clientApi<Record<string, unknown>>(token, '/v1/client/session/account', {
    method: 'POST',
    body: JSON.stringify({ account_id: accountId }),
  });
}

export function listPlatformWallets(token: string, accountId: string) {
  return clientApi<{ wallets: PlatformWallet[] }>(token, `/v1/client/accounts/${accountId}/wallets`);
}

export function listPlatformBankLinks(token: string, accountId: string) {
  return clientApi<{ bank_links: PlatformBankLink[] }>(
    token,
    `/v1/client/accounts/${accountId}/bank-links`,
  );
}

export function registerPlatformWallet(token: string, address: string) {
  return clientApi<PlatformWallet>(token, '/v1/client/wallets', {
    method: 'POST',
    body: JSON.stringify({ address, chain: 'XRPL' }),
  });
}

export function initiatePlatformTransfer(
  token: string,
  input: { source_wallet_id: string; destination_wallet_id: string; amount: string },
) {
  return clientApi<PlatformTransfer>(token, '/v1/client/transfers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
