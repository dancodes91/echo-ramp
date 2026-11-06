import { beforeEach, describe, expect, it, vi } from 'vitest';

import { money } from '../../src/domain/money.js';
import { MovementDirection, MovementStatus, type RailOrder } from '../../src/types/index.js';

const findQuote = vi.fn();
const findByIdempotencyKey = vi.fn();
const createOrder = vi.fn();

vi.mock('../../src/db/repositories/rail-quotes.repo.js', () => ({
  railQuotesRepo: {
    findById: (...args: unknown[]) => findQuote(...args),
    markExpired: vi.fn(),
    markAccepted: vi.fn(),
  },
}));

vi.mock('../../src/db/repositories/rail-orders.repo.js', () => ({
  railOrdersRepo: {
    findByIdempotencyKey: (...args: unknown[]) => findByIdempotencyKey(...args),
    findByQuoteId: vi.fn(),
    create: (...args: unknown[]) => createOrder(...args),
    appendEvent: vi.fn(),
  },
}));

vi.mock('../../src/services/business-standing.service.js', () => ({
  businessStandingService: {
    requireBusinessMovement: vi.fn().mockResolvedValue(undefined),
  },
}));

import { railService } from '../../src/services/rail.service.js';

const KEY = '11111111-1111-4111-8111-111111111111';

function storedOrder(): RailOrder {
  return {
    id: 'order-1',
    accountId: 'acc-1',
    userId: 'user-1',
    railQuoteId: 'quote-1',
    provider: 'honeycoin',
    direction: MovementDirection.FiatToCrypto,
    corridor: 'KE',
    fiat: money(500000n, 2, 'KES'),
    crypto: money(1000000n, 6, 'USDC'),
    asset: 'USDC',
    chain: 'base',
    walletId: 'wallet-1',
    providerRef: 'hc-tx-1',
    externalReference: 'echo_ref',
    idempotencyKey: KEY,
    fiatDepositAccountId: null,
    fiatPayoutAccountId: null,
    instructions: { kind: 'mobile_money' },
    instructionsExpireAt: null,
    status: MovementStatus.Pending,
    providerStatus: 'pending',
    failureReason: null,
    refundTxHash: null,
    submittedAt: null,
    confirmedAt: null,
    failedAt: null,
    settlementMode: null,
    settlementAddress: null,
    createdAt: new Date('2026-10-08T00:00:00.000Z'),
    updatedAt: new Date('2026-10-08T00:00:00.000Z'),
  };
}

describe('rail order idempotency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findQuote.mockResolvedValue({
      id: 'quote-1',
      accountId: 'acc-1',
      userId: 'user-1',
      provider: 'honeycoin',
    });
    findByIdempotencyKey.mockResolvedValue(storedOrder());
  });

  it('returns the first order when the same key is used again', async () => {
    const input = {
      userId: 'user-1',
      accountId: 'acc-1',
      quoteId: 'quote-1',
      idempotencyKey: KEY,
    };

    const first = await railService.createOrder(input);
    const second = await railService.createOrder(input);

    expect(second.id).toBe(first.id);
    expect(second.id).toBe('order-1');
    expect(createOrder).not.toHaveBeenCalled();
    expect(findByIdempotencyKey).toHaveBeenCalledWith('honeycoin', KEY);
  });
});
