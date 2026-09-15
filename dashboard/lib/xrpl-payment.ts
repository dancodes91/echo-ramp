/**
 * Widget-side XRPL / RLUSD helpers for Palisade submitTransaction.
 *
 * Encoding path (confirmed by Ripple):
 *   build tx → client.autofill() → encodeForSigning() → palisade.submitTransaction()
 * Never call encode() before Palisade — that is for already-signed blobs.
 */

import { Client, encodeForSigning, type Payment, type TrustSet } from 'xrpl';

import { xrplPublicEnv } from './palisade/env';

/** Official hex currency code for RLUSD (ASCII "RLUSD" padded to 160 bits). */
export const RLUSD_CURRENCY_HEX = '524C555344000000000000000000000000000000';

export const RLUSD_ISSUER_TESTNET = 'rQhWct2fv4Vc4KRjRgMrxa8xPN9Zx9iLKV';

export type XrplNetworkName = 'testnet' | 'mainnet' | 'devnet';

export interface WidgetXrplConfig {
  network: XrplNetworkName;
  wsUrl: string;
  currency: string;
  issuer: string;
  faucetEnabled: boolean;
  faucetUrl: string | null;
}

const DEFAULT_WS: Record<XrplNetworkName, string> = {
  testnet: 'wss://s.altnet.rippletest.net:51233',
  mainnet: 'wss://xrplcluster.com',
  devnet: 'wss://s.devnet.rippletest.net:51233',
};

const DEFAULT_FAUCET: Record<XrplNetworkName, string | null> = {
  testnet: 'https://faucet.altnet.rippletest.net/accounts',
  mainnet: null,
  devnet: 'https://faucet.devnet.rippletest.net/accounts',
};

export function resolveWidgetXrplConfig(
  overrides: Partial<{
    network: string;
    wsUrl: string;
    currency: string;
    issuer: string;
    faucetEnabled: boolean;
  }> = {},
): WidgetXrplConfig {
  const rawNetwork =
    overrides.network ?? xrplPublicEnv('VITE_XRPL_NETWORK') ?? 'testnet';
  const network = (['testnet', 'mainnet', 'devnet'].includes(rawNetwork)
    ? rawNetwork
    : 'testnet') as XrplNetworkName;

  const currency =
    (overrides.currency !== undefined ? overrides.currency.trim() : undefined) ||
    xrplPublicEnv('VITE_RLUSD_CURRENCY')?.trim() ||
    RLUSD_CURRENCY_HEX;

  // Explicit issuer: '' must fail closed (do not fall back to env).
  const resolvedIssuer =
    overrides.issuer !== undefined
      ? overrides.issuer.trim()
      : xrplPublicEnv('VITE_RLUSD_ISSUER')?.trim() ||
        (network === 'mainnet' ? '' : RLUSD_ISSUER_TESTNET);

  if (network === 'mainnet' && !resolvedIssuer) {
    throw new Error(
      'RLUSD issuer is required on mainnet. Set VITE_RLUSD_ISSUER or pass issuer from payment instructions.',
    );
  }
  if (!resolvedIssuer) {
    throw new Error('RLUSD issuer is not configured.');
  }

  const envFaucet =
    (xrplPublicEnv('VITE_XRPL_FAUCET_ENABLED') ?? 'false').toLowerCase() === 'true';
  const faucetEnabled =
    (overrides.faucetEnabled ?? envFaucet) && network !== 'mainnet';

  return {
    network,
    wsUrl:
      (overrides.wsUrl !== undefined ? overrides.wsUrl.trim() : undefined) ||
      xrplPublicEnv('VITE_XRPL_WS_URL')?.trim() ||
      DEFAULT_WS[network],
    currency,
    issuer: resolvedIssuer,
    faucetEnabled,
    faucetUrl: faucetEnabled
      ? xrplPublicEnv('VITE_XRPL_FAUCET_URL')?.trim() || DEFAULT_FAUCET[network]
      : null,
  };
}

export type AccountReadiness =
  | { status: 'ready'; balanceXrp: string; trustLimit: string; iouBalance: string }
  | { status: 'needs_activation' }
  | { status: 'needs_funding'; balanceXrp: string; minReserveXrp: number }
  | { status: 'needs_trustline'; balanceXrp: string }
  | { status: 'error'; message: string };

/** Official testnet RLUSD faucet (XRP faucet does not mint RLUSD). */
export const RLUSD_TESTNET_FAUCET_URL = 'https://tryrlusd.com/';

const DEFAULT_RESERVE_XRP = 1;
const DEFAULT_OWNER_RESERVE_XRP = 0.2;

/** Strip trailing zeros so XRPL Amount.value stays a clean decimal string. */
export function formatIssuedAmount(amount: string): string {
  const trimmed = amount.trim();
  if (!trimmed) {
    return trimmed;
  }
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return trimmed;
  }
  if (!trimmed.includes('.')) {
    return trimmed.replace(/^(-?)0+(\d)/, '$1$2') || '0';
  }
  const normalized = trimmed.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return normalized === '-0' ? '0' : normalized;
}

export function hasSufficientIouBalance(iouBalance: string, amount: string): boolean {
  const balance = Number(iouBalance);
  const needed = Number(formatIssuedAmount(amount));
  if (!Number.isFinite(balance) || !Number.isFinite(needed) || needed <= 0) {
    return false;
  }
  return balance + 1e-12 >= needed;
}

export async function withXrplClient<T>(
  wsUrl: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client(wsUrl);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.disconnect();
  }
}

export async function checkAccountReadiness(input: {
  wsUrl: string;
  address: string;
  currency: string;
  issuer: string;
}): Promise<AccountReadiness> {
  try {
    return await withXrplClient(input.wsUrl, async (client) => {
      let balanceXrp = '0';
      try {
        balanceXrp = String(await client.getXrpBalance(input.address));
      } catch {
        return { status: 'needs_activation' };
      }

      const balance = Number(balanceXrp);
      // Base reserve + one owner object (trustline). Exact reserves vary by fee
      // settings; this is a conservative local gate before TrustSet/Payment.
      const minReserve = DEFAULT_RESERVE_XRP + DEFAULT_OWNER_RESERVE_XRP;
      if (Number.isFinite(balance) && balance < minReserve) {
        return { status: 'needs_funding', balanceXrp, minReserveXrp: minReserve };
      }

      const lines = await client.request({
        command: 'account_lines',
        account: input.address,
        peer: input.issuer,
        ledger_index: 'validated',
      });

      const match = lines.result.lines.find(
        (line) =>
          normalizeCurrency(line.currency) === normalizeCurrency(input.currency) &&
          line.account === input.issuer,
      );

      if (!match || Number(match.limit) <= 0) {
        return { status: 'needs_trustline', balanceXrp };
      }

      return {
        status: 'ready',
        balanceXrp,
        trustLimit: match.limit,
        iouBalance: match.balance ?? '0',
      };
    });
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Unable to query XRPL account',
    };
  }
}

/** Normalize ASCII currency codes and padded hex so comparisons are stable. */
export function normalizeCurrency(value: string): string {
  const trimmed = value.trim().toUpperCase();
  if (/^[0-9A-F]{40}$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.length <= 3) {
    return trimmed.padEnd(3, '\0');
  }
  // Encode longer ASCII codes the way XRPL does (hex + zero pad to 40).
  let hex = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    hex += trimmed.charCodeAt(i).toString(16).toUpperCase().padStart(2, '0');
  }
  return hex.padEnd(40, '0');
}

export interface BuildPaymentInput {
  account: string;
  publicKey: string;
  destination: string;
  amount: string;
  currency: string;
  issuer: string;
  destinationTag?: number | null;
  memo?: string | null;
}

export function buildRlusdPayment(input: BuildPaymentInput): Payment {
  const payment: Payment = {
    TransactionType: 'Payment',
    Account: input.account,
    Destination: input.destination,
    Amount: {
      currency: input.currency,
      issuer: input.issuer,
      value: formatIssuedAmount(input.amount),
    },
    SigningPubKey: input.publicKey,
  };

  if (typeof input.destinationTag === 'number') {
    payment.DestinationTag = input.destinationTag;
  }

  if (input.memo && input.memo.trim()) {
    const bytes = new TextEncoder().encode(input.memo.trim());
    let hex = '';
    for (const byte of bytes) {
      hex += byte.toString(16).toUpperCase().padStart(2, '0');
    }
    payment.Memos = [
      {
        Memo: {
          MemoData: hex,
        },
      },
    ];
  }

  return payment;
}

export interface BuildTrustSetInput {
  account: string;
  publicKey: string;
  currency: string;
  issuer: string;
  /** Max RLUSD the wallet will hold. */
  limit?: string;
}

export function buildRlusdTrustSet(input: BuildTrustSetInput): TrustSet {
  return {
    TransactionType: 'TrustSet',
    Account: input.account,
    LimitAmount: {
      currency: input.currency,
      issuer: input.issuer,
      value: input.limit ?? '1000000000',
    },
    SigningPubKey: input.publicKey,
  };
}

/**
 * Autofill Sequence/Fee/LastLedgerSequence/NetworkID and encode for Palisade.
 * Returns the hex string from encodeForSigning — never encode().
 */
export async function prepareEncodedTransaction(
  wsUrl: string,
  tx: Payment | TrustSet,
): Promise<{ prepared: Payment | TrustSet; signingPayload: string }> {
  return withXrplClient(wsUrl, async (client) => {
    const prepared = await client.autofill(tx);
    const signingPayload = encodeForSigning(prepared);
    return { prepared, signingPayload };
  });
}

/**
 * Fund a Palisade-managed address on testnet via the faucet destination API.
 * Must never be called with a generated xrpl.Wallet (Rheza does not hold keys).
 */
export async function fundAddressViaFaucet(input: {
  faucetUrl: string;
  address: string;
  amountXrp?: string;
}): Promise<{ classicAddress: string; balance: number | null }> {
  const response = await fetch(input.faucetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      destination: input.address,
      xrpAmount: input.amountXrp,
      userAgent: 'echo-ramp-widget',
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Faucet funding failed (${response.status}): ${text || response.statusText}`);
  }

  const body = (await response.json()) as {
    account?: { classicAddress?: string; address?: string };
    amount?: number;
    balance?: number;
  };

  return {
    classicAddress:
      body.account?.classicAddress ?? body.account?.address ?? input.address,
    balance: body.balance ?? body.amount ?? null,
  };
}
