import { getBankAggregatorAdapter } from '../adapters/index.js';
import { bankLinksRepo } from '../db/repositories/bank-links.repo.js';
import { webhooksRepo } from '../db/repositories/webhooks.repo.js';
import { BankLinkStatus } from '../types/index.js';

export class BankAggregatorWebhookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'BankAggregatorWebhookError';
  }
}

export async function handleBankAggregatorWebhook(
  rawBody: string,
  payload: unknown,
  signature: string | undefined,
): Promise<{ inboxId: string; duplicate: boolean }> {
  const plaid = getBankAggregatorAdapter('plaid_us');
  const signatureVerified = plaid.verifyWebhookSignature(rawBody, signature);

  const body = payload as {
    webhook_type?: string;
    webhook_code?: string;
    item_id?: string;
    transfer_id?: string;
  };

  const externalEventId =
    body.transfer_id ??
    (body.item_id && body.webhook_code
      ? `${body.webhook_type ?? 'ITEM'}:${body.webhook_code}:${body.item_id}`
      : null);

  const { record, duplicate } = await webhooksRepo.storeInbound(
    'plaid',
    payload,
    signatureVerified,
    externalEventId,
  );

  if (!signatureVerified) {
    throw new BankAggregatorWebhookError('invalid_signature', 'Invalid Plaid webhook signature', 401);
  }

  if (duplicate) {
    return { inboxId: record.id, duplicate: true };
  }

  if (body.webhook_code === 'ITEM_LOGIN_REQUIRED' && body.item_id) {
    const link = await bankLinksRepo.findByProviderItemId(body.item_id);
    if (link) {
      await bankLinksRepo.updateStatus(link.id, BankLinkStatus.Unlinked);
    }
  }

  await webhooksRepo.markProcessed(record.id);
  return { inboxId: record.id, duplicate: false };
}
