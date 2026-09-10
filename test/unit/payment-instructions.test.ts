import { afterEach, describe, expect, it, vi } from 'vitest';

import { ordersRepo } from '../../src/db/repositories/orders.repo.js';
import { sessionsRepo } from '../../src/db/repositories/sessions.repo.js';
import { walletsRepo } from '../../src/db/repositories/wallets.repo.js';
import { orderService } from '../../src/services/order.service.js';
import {
  OrderStatus,
  RoutingProvider,
  SessionDirection,
  SessionState,
  type EchoOrder,
  type EchoSession,
  type UserWallet,
} from '../../src/types/index.js';

const now = new Date();

const session: EchoSession = {
  id: 'session-1',
  integratorId: 'integrator-1',
  userId: 'user-1',
  accountId: 'account-1',
  direction: SessionDirection.OffRamp,
  sourceAsset: 'USDC',
  targetAsset: 'USD',
  amountNumeric: '10.00',
  amountCurrency: 'USD',
  state: SessionState.FundingPending,
  subStatus: {},
  corridor: 'US',
  metadata: {},
  idempotencyKey: 'idem-1',
  clientTokenVersion: 1,
  expiresAt: now,
  createdAt: now,
  updatedAt: now,
};

const order: EchoOrder = {
  id: 'order-1',
  sessionId: session.id,
  quoteId: 'quote-1',
  providerOrderId: 'provider-order-1',
  direction: 'off_ramp',
  fiatAmount: '10.00',
  cryptoAmount: '9.950000',
  userWalletId: 'wallet-1',
  routingProvider: RoutingProvider.Lydiam,
  complianceStatus: null,
  programmeDepositAddress: '0x0000000000000000000000000000000000000002',
  status: OrderStatus.Submitted,
  txHash: null,
  filledAt: null,
  settledAt: null,
  failureReason: null,
  createdAt: now,
  updatedAt: now,
};

const wallet: UserWallet = {
  id: 'wallet-1',
  userId: session.userId,
  accountId: session.accountId,
  address: '0x0000000000000000000000000000000000000001',
  chain: 'eip155:8453',
  asset: 'USDC',
  provider: 'privy',
  externalWalletId: 'privy-wallet-1',
  externalId: session.accountId,
  entityType: null,
  entityId: null,
  entityAssignedAt: null,
  createdAt: now,
};

afterEach(() => vi.restoreAllMocks());

describe('generalized payment instructions', () => {
  it('returns an exact server-authoritative EVM ERC-20 payload', async () => {
    vi.spyOn(ordersRepo, 'findById').mockResolvedValue(order);
    vi.spyOn(sessionsRepo, 'findById').mockResolvedValue(session);
    vi.spyOn(walletsRepo, 'findById').mockResolvedValue(wallet);

    const instructions = await orderService.getPaymentInstructions(order.id, session.userId);

    expect(instructions).toEqual({
      kind: 'evm_erc20',
      orderId: order.id,
      chainId: 'eip155:8453',
      token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      sourceAddress: wallet.address,
      to: order.programmeDepositAddress,
      amount: order.cryptoAmount,
      decimals: 6,
      asset: 'USDC',
      memo: null,
    });
  });
});
