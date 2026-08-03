import { randomBytes } from 'node:crypto';

import { config } from '../config/index.js';
import { useXrplLiveMonitor } from '../lib/adapter-mode.js';
import { isValidXrplClassicAddress } from '../lib/xrpl-address.js';
import { normalizeCurrencyHex } from '../lib/xrpl-currency.js';

export interface XrplTransactionVerification {
  valid: boolean;
  reason?: string;
  /** True when the ledger has not yet validated the tx — caller should retry. */
  retryable?: boolean;
}

export interface VerifyPaymentInput {
  txHash: string;
  sourceAddress: string;
  destinationAddress: string;
  amount: string;
  /** Issued-currency code (hex or ASCII). Omit for XRP-only checks. */
  currency?: string | null;
  /** Issued-currency issuer. Required with currency for IOU payments. */
  issuer?: string | null;
  destinationTag?: number | null;
}

// ─── Simulated XRPL ledger (stub mode) ───────────────────────────────────────
// Lets local demos exercise the same verification path as production: a
// "broadcast" registers a tx here, and verification checks source/destination/
// amount against it exactly like the live JSON-RPC path does.

interface StubLedgerTransaction {
  source: string;
  destination: string;
  amount: string;
  asset: string;
  currency?: string;
  issuer?: string;
  destinationTag?: number | null;
  result: 'tesSUCCESS' | 'tecPATH_DRY';
}

const stubLedger = new Map<string, StubLedgerTransaction>();
// Wallet pairs that have broadcast via the simulator: for these, unknown
// hashes are rejected (strict, production-like) instead of the legacy
// permissive fallback.
const stubBroadcastPairs = new Set<string>();

function pairKey(source: string, destination: string): string {
  return `${source}→${destination}`;
}

export function submitStubXrplTransaction(input: {
  source: string;
  destination: string;
  amount: string;
  asset: string;
  currency?: string;
  issuer?: string;
  destinationTag?: number | null;
  fail?: boolean;
}): string {
  const txHash = randomBytes(32).toString('hex').toUpperCase();
  stubLedger.set(txHash, {
    source: input.source,
    destination: input.destination,
    amount: input.amount,
    asset: input.asset,
    currency: input.currency,
    issuer: input.issuer,
    destinationTag: input.destinationTag ?? null,
    result: input.fail ? 'tecPATH_DRY' : 'tesSUCCESS',
  });
  stubBroadcastPairs.add(pairKey(input.source, input.destination));
  return txHash;
}

function verifyAgainstStubLedger(
  tx: StubLedgerTransaction,
  input: VerifyPaymentInput,
): XrplTransactionVerification {
  if (tx.result !== 'tesSUCCESS') {
    return { valid: false, reason: 'transaction_failed' };
  }
  if (tx.source !== input.sourceAddress || tx.destination !== input.destinationAddress) {
    return { valid: false, reason: 'address_mismatch' };
  }
  if (input.amount && Number(tx.amount) !== Number(input.amount)) {
    return { valid: false, reason: 'amount_mismatch' };
  }
  if (input.currency && tx.currency) {
    if (normalizeCurrencyHex(tx.currency) !== normalizeCurrencyHex(input.currency)) {
      return { valid: false, reason: 'currency_mismatch' };
    }
  }
  if (input.issuer && tx.issuer && tx.issuer !== input.issuer) {
    return { valid: false, reason: 'issuer_mismatch' };
  }
  if (
    typeof input.destinationTag === 'number' &&
    tx.destinationTag !== undefined &&
    tx.destinationTag !== null &&
    tx.destinationTag !== input.destinationTag
  ) {
    return { valid: false, reason: 'destination_tag_mismatch' };
  }
  return { valid: true };
}

type AmountField =
  | string
  | { value?: string; currency?: string; issuer?: string }
  | undefined;

interface XrplTxResponse {
  result?: {
    validated?: boolean;
    meta?: { TransactionResult?: string };
    tx_json?: {
      Account?: string;
      Destination?: string;
      DestinationTag?: number;
      DeliverMax?: AmountField;
      Amount?: AmountField;
    };
    // Some rippled builds put fields at the top level of result
    Account?: string;
    Destination?: string;
    DestinationTag?: number;
    Amount?: AmountField;
  };
  error?: string;
}

function extractIssuedAmount(field: AmountField): {
  value: string | null;
  currency: string | null;
  issuer: string | null;
} {
  if (!field) {
    return { value: null, currency: null, issuer: null };
  }
  if (typeof field === 'string') {
    return { value: field, currency: 'XRP', issuer: null };
  }
  return {
    value: field.value ?? null,
    currency: field.currency ?? null,
    issuer: field.issuer ?? null,
  };
}

/** XRPL monitor — stub in test; optional JSON-RPC verification when XRPL_RPC_URL set. */
export class XrplMonitorAdapter {
  async verifyTransferTransaction(
    txHash: string,
    sourceAddress: string,
    destinationAddress: string,
    amount: string,
  ): Promise<XrplTransactionVerification> {
    return this.verifyPayment({
      txHash,
      sourceAddress,
      destinationAddress,
      amount,
    });
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<XrplTransactionVerification> {
    const { txHash, sourceAddress, destinationAddress, amount } = input;

    if (!txHash || txHash.length < 16) {
      return { valid: false, reason: 'invalid_tx_hash_format' };
    }

    if (/^INVALID/i.test(txHash)) {
      return { valid: false, reason: 'transaction_not_found' };
    }

    if (!isValidXrplClassicAddress(sourceAddress) || !isValidXrplClassicAddress(destinationAddress)) {
      return { valid: false, reason: 'invalid_address' };
    }

    if (!useXrplLiveMonitor()) {
      const stubTx = stubLedger.get(txHash);
      if (stubTx) {
        return verifyAgainstStubLedger(stubTx, input);
      }
      if (stubBroadcastPairs.has(pairKey(sourceAddress, destinationAddress))) {
        return { valid: false, reason: 'transaction_not_found' };
      }
      // Legacy permissive path for hand-typed hashes in stub demos/tests.
      return { valid: true };
    }

    try {
      const response = await fetch(config.XRPL_RPC_URL!, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'tx',
          params: [{ transaction: txHash, binary: false }],
        }),
      });

      if (!response.ok) {
        return { valid: false, reason: 'xrpl_rpc_error', retryable: true };
      }

      const body = (await response.json()) as XrplTxResponse;
      if (body.error === 'txnNotFound') {
        return { valid: false, reason: 'transaction_not_found', retryable: true };
      }

      if (body.result?.meta?.TransactionResult !== 'tesSUCCESS') {
        // Not yet validated / still pending inclusion.
        if (body.result?.validated === false) {
          return { valid: false, reason: 'transaction_pending', retryable: true };
        }
        return { valid: false, reason: 'transaction_failed' };
      }

      if (body.result.validated === false) {
        return { valid: false, reason: 'transaction_pending', retryable: true };
      }

      const txJson = body.result.tx_json ?? {
        Account: body.result.Account,
        Destination: body.result.Destination,
        DestinationTag: body.result.DestinationTag,
        Amount: body.result.Amount,
        DeliverMax: undefined as AmountField,
      };
      if (!txJson.Account) {
        return { valid: false, reason: 'transaction_not_found', retryable: true };
      }

      const account = txJson.Account;
      const destination = txJson.Destination;
      if (account !== sourceAddress || destination !== destinationAddress) {
        return { valid: false, reason: 'address_mismatch' };
      }

      if (
        typeof input.destinationTag === 'number' &&
        typeof txJson.DestinationTag === 'number' &&
        txJson.DestinationTag !== input.destinationTag
      ) {
        return { valid: false, reason: 'destination_tag_mismatch' };
      }

      const amountField = extractIssuedAmount(txJson.DeliverMax);
      const fallback = extractIssuedAmount(txJson.Amount);
      const issued = amountField.value ? amountField : fallback;

      if (issued.value && amount) {
        const isXrp =
          issued.currency === 'XRP' || (!issued.currency && typeof txJson.Amount === 'string');
        if (isXrp) {
          if (issued.value !== amount) {
            return { valid: false, reason: 'amount_mismatch' };
          }
        } else if (Number(issued.value) !== Number(amount)) {
          return { valid: false, reason: 'amount_mismatch' };
        }
      }

      if (input.currency && issued.currency) {
        if (normalizeCurrencyHex(issued.currency) !== normalizeCurrencyHex(input.currency)) {
          return { valid: false, reason: 'currency_mismatch' };
        }
      }

      if (input.issuer && issued.issuer && issued.issuer !== input.issuer) {
        return { valid: false, reason: 'issuer_mismatch' };
      }

      return { valid: true };
    } catch {
      return { valid: false, reason: 'xrpl_rpc_unreachable', retryable: true };
    }
  }

  validateAddress(address: string): boolean {
    return isValidXrplClassicAddress(address);
  }
}

let xrplMonitorInstance: XrplMonitorAdapter | null = null;

export function getXrplMonitorAdapter(): XrplMonitorAdapter {
  if (!xrplMonitorInstance) {
    xrplMonitorInstance = new XrplMonitorAdapter();
  }
  return xrplMonitorInstance;
}
