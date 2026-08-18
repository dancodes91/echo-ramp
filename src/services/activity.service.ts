import { AccountAccessRole } from '../types/index.js';
import { accountService } from './account.service.js';
import { bankLinksRepo } from '../db/repositories/bank-links.repo.js';
import { ordersRepo } from '../db/repositories/orders.repo.js';
import { transfersRepo } from '../db/repositories/transfers.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';

export type ActivityKind = 'transfer' | 'order' | 'bank_link' | 'wallet';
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
}

export class ActivityService {
  async listForAccount(userId: string, accountId: string, limit = 50): Promise<ActivityItem[]> {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);

    const [transfers, orders, bankLinks, wallets] = await Promise.all([
      transfersRepo.findByAccountId(accountId, limit),
      ordersRepo.findByAccountId(accountId, limit),
      bankLinksRepo.findByAccountId(accountId),
      walletsRepo.findByAccountId(accountId),
    ]);

    const items: ActivityItem[] = [];

    for (const transfer of transfers) {
      const outbound = transfer.sourceAccountId === accountId;
      items.push({
        id: `transfer:${transfer.id}`,
        kind: 'transfer',
        title: outbound ? 'Sent to Echo account' : 'Received from Echo account',
        amount: transfer.amount,
        asset: transfer.asset,
        direction: outbound ? 'out' : 'in',
        status: transfer.status,
        created_at: transfer.createdAt.toISOString(),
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
      });
    }

    return items
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, limit);
  }
}

export const activityService = new ActivityService();
