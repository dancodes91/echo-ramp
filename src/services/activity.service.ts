import { centsToUsd } from '../adapters/n3xt/n3xt-map.js';
import { config } from '../config/index.js';
import { AccountAccessRole } from '../types/index.js';
import { accountService } from './account.service.js';
import { businessPaymentsService } from './business-payments.service.js';
import { bankLinksRepo } from '../db/repositories/bank-links.repo.js';
import { ordersRepo } from '../db/repositories/orders.repo.js';
import { transfersRepo } from '../db/repositories/transfers.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { accountsRepo } from '../db/repositories/accounts.repo.js';
import { businessPaymentsRepo, type BusinessPaymentRow } from '../db/repositories/business-payments.repo.js';
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { walletActionsRepo } from '../db/repositories/wallet-actions.repo.js';
import { formatMoney } from '../domain/money.js';
import { railActivityLabel } from '../domain/hub-catalog.js';
import { getProviderDescriptor } from '../adapters/registry.js';
import { chainByEvmChainId, getChain } from '../lib/chains.js';
import { logger } from '../lib/logger.js';
import {
  MovementDirection,
  WalletActionKind,
  type WalletAction,
} from '../types/index.js';

export type ActivityKind =
  | 'transfer'
  | 'order'
  | 'bank_link'
  | 'wallet'
  | 'rail_order'
  | 'wallet_action'
  | 'business_payment';
export type ActivityDirection = 'in' | 'out' | 'neutral';

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  title: string;
  amount: string | null;
  asset: string | null;
  direction: ActivityDirection;
  status: string;
  created_at: string;
  reference: string | null;
  counterparty_label: string | null;
  explorer_url: string | null;
}

function xrplExplorerTx(hash: string | null | undefined): string | null {
  if (!hash || hash.startsWith('stub-')) {
    return null;
  }
  const host = config.XRPL_NETWORK === 'mainnet' ? 'https://livenet.xrpl.org' : 'https://testnet.xrpl.org';
  return `${host}/transactions/${hash}`;
}

const log = logger.child({ name: 'activity' });

export class ActivityService {
  async listForAccount(userId: string, accountId: string, limit = 50): Promise<ActivityItem[]> {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    await businessPaymentsService.syncAccount(accountId).catch((error: unknown) => {
      log.warn({ err: error, accountId }, 'business_payment_sync_failed');
    });

    const [transfers, orders, bankLinks, wallets, railOrders, walletActions, businessPayments] = await Promise.all([
      transfersRepo.findByAccountId(accountId, limit),
      ordersRepo.findByAccountId(accountId, limit),
      bankLinksRepo.findByAccountId(accountId),
      walletsRepo.findByAccountId(accountId),
      railOrdersRepo.listByAccountId(accountId),
      walletActionsRepo.listByAccountId(accountId),
      businessPaymentsRepo.listByAccount(accountId, limit),
    ]);

    const counterpartAccountIds = new Set<string>();
    for (const transfer of transfers) {
      const other =
        transfer.sourceAccountId === accountId
          ? transfer.destinationAccountId
          : transfer.sourceAccountId;
      if (other) {
        counterpartAccountIds.add(other);
      }
    }
    const labels = new Map<string, string>();
    await Promise.all(
      [...counterpartAccountIds].map(async (id) => {
        const account = await accountsRepo.findById(id);
        if (account) {
          labels.set(id, account.displayName);
        }
      }),
    );

    const items: ActivityItem[] = [];

    for (const transfer of transfers) {
      const outbound = transfer.sourceAccountId === accountId;
      const otherId = outbound ? transfer.destinationAccountId : transfer.sourceAccountId;
      const counterparty = otherId ? labels.get(otherId) ?? null : null;
      items.push({
        id: `transfer:${transfer.id}`,
        kind: 'transfer',
        title: outbound
          ? counterparty
            ? `Sent to ${counterparty}`
            : 'Sent to Rheza account'
          : counterparty
            ? `Received from ${counterparty}`
            : 'Received from Rheza account',
        amount: transfer.amount,
        asset: transfer.asset,
        direction: outbound ? 'out' : 'in',
        status: transfer.status,
        created_at: transfer.createdAt.toISOString(),
        reference: transfer.txHash,
        counterparty_label: counterparty,
        explorer_url: xrplExplorerTx(transfer.txHash),
      });
    }

    for (const order of orders) {
      items.push({
        id: `order:${order.id}`,
        kind: 'order',
        title: order.direction === 'on_ramp' ? 'Added money' : 'Cashed out',
        amount: order.direction === 'on_ramp' ? order.fiatAmount : order.cryptoAmount,
        asset: order.direction === 'on_ramp' ? 'USD' : 'RLUSD',
        direction: order.direction === 'on_ramp' ? 'in' : 'out',
        status: order.status,
        created_at: order.createdAt.toISOString(),
        reference: order.txHash ?? order.id,
        counterparty_label: order.direction === 'on_ramp' ? 'Bank / wire' : 'Payout bank',
        explorer_url: xrplExplorerTx(order.txHash),
      });
    }

    for (const link of bankLinks) {
      items.push({
        id: `bank:${link.id}`,
        kind: 'bank_link',
        title: link.institutionName
          ? `Bank connected · ${link.institutionName}`
          : 'Bank connected',
        amount: null,
        asset: null,
        direction: 'neutral',
        status: link.status,
        created_at: (link.linkedAt ?? link.createdAt).toISOString(),
        reference: link.id,
        counterparty_label: link.institutionName,
        explorer_url: null,
      });
    }

    for (const rail of railOrders) {
      const inbound = rail.direction === MovementDirection.FiatToCrypto;
      const label = railActivityLabel(rail.provider, rail.corridor, rail.fiat.asset);
      items.push({
        id: `rail:${rail.id}`,
        kind: 'rail_order',
        title: inbound ? `On-ramp · ${label}` : `Off-ramp · ${label}`,
        amount: inbound ? formatMoney(rail.fiat) : formatMoney(rail.crypto),
        asset: inbound ? rail.fiat.asset : rail.asset,
        direction: inbound ? 'in' : 'out',
        status: rail.status,
        created_at: rail.createdAt.toISOString(),
        reference: rail.providerRef ?? rail.externalReference,
        counterparty_label: getProviderDescriptor(rail.provider)?.displayName ?? rail.provider,
        explorer_url: null,
      });
    }

    for (const action of walletActions) {
      items.push(toWalletActionActivityItem(action));
    }

    for (const payment of businessPayments) {
      items.push(toBusinessPaymentActivityItem(payment));
    }

    for (const wallet of wallets) {
      items.push({
        id: `wallet:${wallet.id}`,
        kind: 'wallet',
        title: 'Wallet added',
        amount: null,
        asset: wallet.asset,
        direction: 'neutral',
        status: 'approved',
        created_at: wallet.createdAt.toISOString(),
        reference: wallet.address,
        counterparty_label: null,
        explorer_url: null,
      });
    }

    return items
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, limit);
  }
}

export function toBusinessPaymentActivityItem(payment: BusinessPaymentRow): ActivityItem {
  const name = payment.counterpartyName;
  let title = name ? `Paid ${name}` : 'Paid a business';
  if (payment.kind === 'fee') {
    title = 'N3XT fee';
  } else if (payment.kind === 'deposit') {
    title = 'Deposit';
  } else if (payment.kind === 'internal') {
    title = 'Transfer inside the business';
  } else if (payment.kind === 'escrow') {
    title = payment.direction === 'in' ? `Escrow from ${name ?? 'a business'}` : `Escrow to ${name ?? 'a business'}`;
  } else if (payment.direction === 'in') {
    title = name ? `Received from ${name}` : 'Received from a business';
  }
  return {
    id: `business_payment:${payment.id}`,
    kind: 'business_payment',
    title,
    amount: centsToUsd(payment.amountBase),
    asset: 'USD',
    direction: payment.direction === 'internal' ? 'neutral' : payment.direction,
    status: payment.status,
    created_at: payment.createdAt.toISOString(),
    reference: payment.providerPaymentId,
    counterparty_label: payment.kind === 'fee' ? 'N3XT fee' : name,
    explorer_url: null,
  };
}

export function toWalletActionActivityItem(action: WalletAction): ActivityItem {
  const inbound =
    action.kind === WalletActionKind.FiatDeposit ||
    action.kind === WalletActionKind.EarnDeposit ||
    action.kind === WalletActionKind.IncentiveClaim;
  const outbound =
    action.kind === WalletActionKind.FiatPayout ||
    action.kind === WalletActionKind.EarnWithdraw ||
    action.kind === WalletActionKind.Transfer;
  const method =
    typeof action.metadata.method === 'string' ? action.metadata.method.replace(/_/g, ' ') : null;

  return {
    id: `wallet_action:${action.id}`,
    kind: 'wallet_action',
    title: walletActionTitle(action.kind, method),
    amount: action.amount ? formatMoney(action.amount) : null,
    asset: action.amount?.asset ?? null,
    direction: inbound ? 'in' : outbound ? 'out' : 'neutral',
    status: action.status,
    created_at: action.createdAt.toISOString(),
    reference: action.providerActionId ?? action.txHash ?? action.id,
    counterparty_label: getProviderDescriptor(action.provider)?.displayName ?? action.provider,
    explorer_url: explorerUrlForWalletAction(action.chain, action.txHash),
  };
}

function walletActionTitle(kind: WalletActionKind, method: string | null): string {
  switch (kind) {
    case WalletActionKind.FiatDeposit:
      return method ? `Add money · ${method}` : 'Add money';
    case WalletActionKind.FiatPayout:
      return method ? `Cash out · ${method}` : 'Cash out';
    case WalletActionKind.Transfer:
      return 'Wallet transfer';
    case WalletActionKind.Swap:
      return 'Swap';
    case WalletActionKind.EarnDeposit:
      return 'Earn deposit';
    case WalletActionKind.EarnWithdraw:
      return 'Earn withdraw';
    case WalletActionKind.IncentiveClaim:
      return 'Incentive claim';
    default:
      return 'Wallet action';
  }
}

function explorerUrlForWalletAction(chain: string | null, txHash: string | null): string | null {
  if (!chain || !txHash) {
    return null;
  }
  const caip2 = chain.toLowerCase().startsWith('eip155:')
    ? chain.toLowerCase()
    : chain.match(/^EIP155:(\d+)$/i)
      ? `eip155:${chain.split(':')[1]}`
      : chain;
  const definition = getChain(caip2) ?? chainByEvmChainId(Number(caip2.split(':')[1]));
  return definition ? definition.explorerTxUrl(txHash) : null;
}

export const activityService = new ActivityService();
