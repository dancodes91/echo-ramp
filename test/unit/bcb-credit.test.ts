import { afterEach, describe, expect, it, vi } from 'vitest';

describe('BCB credit receipt', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('keeps the amount as the decimal text from the payload', async () => {
    const { parseBcbCreditReceipt, bcbCreditEventId } = await import('../../src/adapters/bcb.adapter.js');
    const raw =
      '{"transactions":[{"id":"tx-9","amount_actual":9007199254740993.19,"currency":"USD","credit":true,"iban":"GB00TEST","reference":"echo-1"}]}';

    const deposit = parseBcbCreditReceipt(raw);

    expect(deposit.amount).toBe('9007199254740993.19');
    expect(deposit.correlationId).toBe('echo-1');
    expect(bcbCreditEventId(deposit.transactionId)).toBe('credit:tx-9');
    expect(
      parseBcbCreditReceipt({
        transactions: [
          {
            id: 'tx-9',
            amount_actual: '9007199254740993.19',
            currency: 'USD',
            credit: true,
            iban: 'GB00TEST',
            reference: 'echo-1',
          },
        ],
      }).amount,
    ).toBe('9007199254740993.19');
  });

  it('parses a verified payload when the signature is not presented again', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.stubEnv('DEV_SKIP_BCB_WEBHOOK_SIG', 'false');
    vi.stubEnv('BCB_WEBHOOK_SECRET', 'bcb-webhook-secret');

    const { BcbAdapter, parseBcbCreditReceipt } = await import('../../src/adapters/bcb.adapter.js');
    const raw =
      '{"transactions":[{"id":"tx-1","amount_actual":100.10,"currency":"USD","credit":true,"iban":"GB00TEST"}]}';
    const adapter = new BcbAdapter();

    expect(parseBcbCreditReceipt(raw).amount).toBe('100.10');
    await expect(adapter.handleFiatReceiptWebhook(raw, undefined)).rejects.toMatchObject({
      code: 'invalid_signature',
    });
  });
});
