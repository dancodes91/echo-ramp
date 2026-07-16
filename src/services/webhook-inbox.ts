import { webhooksRepo, WebhookInboxRecord } from '../db/repositories/webhooks.repo.js';

/**
 * Runs a handler under an atomic inbox claim so that concurrent workers (or a
 * redelivery racing an in-flight job) can never process the same inbox row
 * twice: claiming sets processed_at via a conditional UPDATE, and exactly one
 * caller wins. On handler failure the claim is released so the queue retry or
 * a provider redelivery can reprocess the event.
 *
 * Returns true when this call performed the processing, false when the row
 * was missing, unverified, or already claimed/processed.
 */
export async function withClaimedInbox(
  inboxId: string,
  handler: (inbox: WebhookInboxRecord) => Promise<void>,
): Promise<boolean> {
  const claimed = await webhooksRepo.claimForProcessing(inboxId);
  if (!claimed) {
    return false;
  }

  try {
    await handler(claimed);
    return true;
  } catch (err) {
    await webhooksRepo.releaseClaim(inboxId);
    throw err;
  }
}
