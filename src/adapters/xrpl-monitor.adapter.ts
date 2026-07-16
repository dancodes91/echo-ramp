import { randomBytes } from 'node:crypto';

import { config } from '../config/index.js';
import { useXrplLiveMonitor } from '../lib/adapter-mode.js';
import { isValidXrplClassicAddress } from '../lib/xrpl-address.js';

export interface XrplTransactionVerification {
  valid: boolean;
  reason?: string;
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
  fail?: boolean;
}): string {
  const txHash = randomBytes(32).toString('hex').toUpperCase();
  stubLedger.set(txHash, {
    source: input.source,
    destination: input.destination,
    amount: input.amount,
    asset: input.asset,
    result: input.fail ? 'tecPATH_DRY' : 'tesSUCCESS',
  });
  stubBroadcastPairs.add(pairKey(input.source, input.destination));
  return txHash;
}

function verifyAgainstStubLedger(
  tx: StubLedgerTransaction,
  sourceAddress: string,
  destinationAddress: string,
  amount: string,
): XrplTransactionVerification {
  if (tx.result !== 'tesSUCCESS') {
    return { valid: false, reason: 'transaction_failed' };
  }
  if (tx.source !== sourceAddress || tx.destination !== destinationAddress) {
    return { valid: false, reason: 'address_mismatch' };
  }
  if (amount && Number(tx.amount) !== Number(amount)) {
    return { valid: false, reason: 'amount_mismatch' };
  }
  return { valid: true };
}

interface XrplTxResponse {
  result?: {
    meta?: { TransactionResult?: string };
    tx_json?: {
      Account?: string;
      Destination?: string;
      DeliverMax?: string | { value?: string; currency?: string };
      Amount?: string | { value?: string; currency?: string };
    };
  };
}

function extractDeliveredAmount(
  field: string | { value?: string; currency?: string } | undefined,
): string | null {
  if (!field) {
    return null;
  }
  if (typeof field === 'string') {
    return field;
  }
  return field.value ?? null;
}

/** XRPL monitor — stub in test; optional JSON-RPC verification when XRPL_RPC_URL set. */
export class XrplMonitorAdapter {
  async verifyTransferTransaction(
    txHash: string,
    sourceAddress: string,
    destinationAddress: string,
    amount: string,
  ): Promise<XrplTransactionVerification> {
    if (!txHash || txHash.length < 16) {
      return { valid: false, reason: 'invalid_tx_hash_format' };
    }

    if (/^INVALID/i.test(txHash)) {
      return { valid: false, reason: 'transaction_not_found' };
    }

    if (!useXrplLiveMonitor()) {
      // Production-parity path: txs broadcast onto the simulated ledger get the
      // same address/amount checks as live RPC.
      const stubTx = stubLedger.get(txHash);
      if (stubTx) {
        return verifyAgainstStubLedger(stubTx, sourceAddress, destinationAddress, amount);
      }
      // Once this wallet pair has used the simulator, unknown hashes fail like
      // they would on the real ledger; otherwise keep the legacy permissive
      // behaviour so hand-typed hashes (tests, quick demos) still pass.
      if (stubBroadcastPairs.has(pairKey(sourceAddress, destinationAddress))) {
        return { valid: false, reason: 'transaction_not_found' };
      }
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
        return { valid: false, reason: 'xrpl_rpc_error' };
      }

      const body = (await response.json()) as XrplTxResponse;
      if (body.result?.meta?.TransactionResult !== 'tesSUCCESS') {
        return { valid: false, reason: 'transaction_failed' };
      }

      const tx = body.result.tx_json;
      if (!tx) {
        return { valid: false, reason: 'transaction_not_found' };
      }

      if (tx.Account !== sourceAddress || tx.Destination !== destinationAddress) {
        return { valid: false, reason: 'address_mismatch' };
      }

      const delivered =
        extractDeliveredAmount(tx.DeliverMax) ?? extractDeliveredAmount(tx.Amount);
      if (delivered && amount && delivered !== amount) {
        return { valid: false, reason: 'amount_mismatch' };
      }

      return { valid: true };
    } catch {
      return { valid: false, reason: 'xrpl_rpc_unreachable' };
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
