import { EchoTransfer, TransferStatus } from '../types/index.js';

/** Maps internal transfer status to Client API vocabulary. */
export function toClientTransferStatus(status: TransferStatus): string {
  switch (status) {
    case TransferStatus.Pending:
      return 'screening_pending';
    case TransferStatus.Submitted:
      return 'screening_passed';
    case TransferStatus.Confirmed:
      return 'completed';
    case TransferStatus.Failed:
      return 'failed';
    default:
      return status;
  }
}

export function toTransferResponse(transfer: EchoTransfer) {
  return {
    transfer_id: transfer.id,
    session_id: transfer.sessionId,
    source_wallet_id: transfer.sourceWalletId,
    destination_wallet_id: transfer.destinationWalletId,
    asset: transfer.asset,
    amount: transfer.amount,
    tx_hash: transfer.txHash,
    status: toClientTransferStatus(transfer.status),
  };
}
