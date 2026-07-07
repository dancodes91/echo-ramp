import { config } from '../config/index.js';
import { useXrplLiveMonitor } from '../lib/adapter-mode.js';
import { isValidXrplClassicAddress } from '../lib/xrpl-address.js';

export interface XrplTransactionVerification {
  valid: boolean;
  reason?: string;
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
