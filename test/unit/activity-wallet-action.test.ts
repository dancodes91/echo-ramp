import { describe, expect, it } from 'vitest';

import { toWalletActionActivityItem } from '../../src/services/activity.service.js';
import { MovementStatus, WalletActionKind, type WalletAction } from '../../src/types/index.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';

function action(overrides: Partial<WalletAction> = {}): WalletAction {
  return {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    accountId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    userId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    walletId: null,
    provider: 'privy',
    providerActionId: 'act_1',
    kind: WalletActionKind.FiatDeposit,
    chain: 'eip155:1',
    amount: moneyFromDecimalString('25.00', 6, 'USDC'),
    targetAmount: null,
    targetChain: null,
    status: MovementStatus.Submitted,
    providerStatus: 'submitted',
    txHash: '0xabc',
    railOrderId: null,
    earnPositionId: null,
    fiatDepositAccountId: null,
    fiatPayoutAccountId: null,
    idempotencyKey: null,
    failureReason: null,
    metadata: { method: 'stripe_card' },
    submittedAt: null,
    confirmedAt: null,
    createdAt: new Date('2026-09-18T12:00:00.000Z'),
    updatedAt: new Date('2026-09-18T12:00:00.000Z'),
    ...overrides,
  };
}

describe('toWalletActionActivityItem', () => {
  it('shows Privy card funding as in-flight Add money', () => {
    const item = toWalletActionActivityItem(action());
    expect(item.kind).toBe('wallet_action');
    expect(item.title).toBe('Add money · stripe card');
    expect(item.direction).toBe('in');
    expect(item.status).toBe('submitted');
    expect(item.amount).toBe('25.000000');
    expect(item.explorer_url).toBe('https://etherscan.io/tx/0xabc');
  });

  it('shows cash out as outbound', () => {
    const item = toWalletActionActivityItem(
      action({ kind: WalletActionKind.FiatPayout, metadata: { method: 'bridge_bank' } }),
    );
    expect(item.title).toBe('Cash out · bridge bank');
    expect(item.direction).toBe('out');
  });
});
