import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const storeInbound = vi.fn();
const claimForProcessing = vi.fn();
const releaseClaim = vi.fn();
const processBcbDeposit = vi.fn();

vi.mock('../../src/db/repositories/webhooks.repo.js', () => ({
  webhooksRepo: {
    storeInbound: (...args: unknown[]) => storeInbound(...args),
    claimForProcessing: (...args: unknown[]) => claimForProcessing(...args),
    releaseClaim: (...args: unknown[]) => releaseClaim(...args),
  },
}));

vi.mock('../../src/queue/processors/bcb-deposit.processor.js', () => ({
  processBcbDeposit: (...args: unknown[]) => processBcbDeposit(...args),
}));

describe('BCB inbox processing', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    storeInbound.mockReset();
    claimForProcessing.mockReset();
    releaseClaim.mockReset();
    processBcbDeposit.mockReset();
  });

  it('processes a verified event once and does not credit a repeated transaction id', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.stubEnv('DEV_SKIP_BCB_WEBHOOK_SIG', 'false');
    vi.stubEnv('BCB_WEBHOOK_SECRET', 'bcb-webhook-secret');
    vi.stubEnv('QUEUE_ENABLED', 'false');
    vi.resetModules();

    const raw =
      '{"transactions":[{"id":"tx-1","amount_actual":100.10,"currency":"USD","credit":true,"iban":"GB00TEST","reference":"echo-1"}]}';
    const signature = createHmac('sha256', 'bcb-webhook-secret').update(raw).digest('hex');

    const record = {
      id: 'inbox-1',
      source: 'bcb',
      payload: null as unknown,
      signatureVerified: true,
      externalEventId: null as string | null,
      processedAt: null as Date | null,
      createdAt: new Date(),
    };

    storeInbound.mockImplementation(
      async (_source: string, payload: unknown, _verified: boolean, eventId?: string | null) => {
        if (eventId && record.externalEventId === eventId) {
          return { record: { ...record }, duplicate: true };
        }
        record.payload = payload;
        record.externalEventId = eventId ?? null;
        record.processedAt = null;
        return { record: { ...record }, duplicate: false };
      },
    );
    claimForProcessing.mockImplementation(async () => {
      record.processedAt = new Date();
      return { ...record };
    });
    processBcbDeposit.mockResolvedValue(undefined);

    const { handleBcbWebhook } = await import('../../src/services/bcb-webhook.service.js');
    const payload = JSON.parse(raw) as unknown;

    const first = await handleBcbWebhook(raw, payload, signature);
    expect(first.duplicate).toBe(false);
    expect(processBcbDeposit).toHaveBeenCalledTimes(1);
    expect(processBcbDeposit.mock.calls[0]?.[0]).toMatchObject({
      amount: '100.10',
      transactionId: 'tx-1',
      currency: 'USD',
      iban: 'GB00TEST',
      correlationId: 'echo-1',
    });

    const second = await handleBcbWebhook(raw, payload, signature);
    expect(second).toMatchObject({ inboxId: 'inbox-1', queued: false, duplicate: true });
    expect(processBcbDeposit).toHaveBeenCalledTimes(1);
  });
});
