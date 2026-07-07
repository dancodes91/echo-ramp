export async function processTransferConfirmationJob(payload: unknown): Promise<void> {
  const { processTransferConfirmation } = await import('../../services/transfer.service.js');
  const { transferId, txHash } = payload as { transferId: string; txHash: string };
  await processTransferConfirmation({ transferId, txHash });
}
