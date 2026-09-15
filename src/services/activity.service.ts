import { config } from '../config/index.js';
import { AccountAccessRole } from '../types/index.js';
import { accountService } from './account.service.js';
import { bankLinksRepo } from '../db/repositories/bank-links.repo.js';
import { ordersRepo } from '../db/repositories/orders.repo.js';
import { transfersRepo } from '../db/repositories/transfers.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { accountsRepo } from '../db/repositories/accounts.repo.js';
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { formatMoney } from '../domain/money.js';
import { railActivityLabel } from '../domain/hub-catalog.js';
import { getProviderDescriptor } from '../adapters/registry.js';
import { MovementDirection } from '../types/index.js';

export type ActivityKind = 'transfer' | 'order' | 'bank_link' | 'wallet' | 'rail_order';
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

export class ActivityService {
  async listForAccount(userId: string, accountId: string, limit = 50): Promise<ActivityItem[]> {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);

    const [transfers, orders, bankLinks, wallets, railOrders] = await Promise.all([
      transfersRepo.findByAccountId(accountId, limit),
      ordersRepo.findByAccountId(accountId, limit),
      bankLinksRepo.findByAccountId(accountId),
      walletsRepo.findByAccountId(accountId),
      railOrdersRepo.listByAccountId(accountId),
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

export const activityService = new ActivityService();
