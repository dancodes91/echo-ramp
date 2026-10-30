/**
 * GET-only reconciliation sweep across open rail orders and Privy wallet actions.
 *
 * Never re-POSTs creates (rule 17). A Honeycoin outage skips Honeycoin rows and
 * continues with Avenia / OnMeta / Privy. Circuit-open providers are counted
 * as skipped, not failed.
 */
import { enabledProviders } from '../adapters/registry.js';
import { config } from '../config/index.js';
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { walletActionsRepo } from '../db/repositories/wallet-actions.repo.js';
import { isCircuitOpen } from '../lib/circuit-breaker.js';
import { logger } from '../lib/logger.js';
import { enqueueWalletActionPoll } from './wallet-action-lifecycle.js';
import { auditService } from './audit.service.js';
import { railService } from './rail.service.js';

const log = logger.child({ name: 'reconcile' });

const RAIL_PROVIDERS = ['honeycoin', 'avenia', 'onmeta'] as const;

export interface ReconcileProviderCounts {
  scanned: number;
  refreshed: number;
  drifted: number;
  skipped: number;
  errors: number;
}

export interface ReconcileSweepResult {
  scanned: number;
  refreshed: number;
  drifted: number;
  skipped: number;
  errors: number;
  providers: Record<string, ReconcileProviderCounts>;
}

function emptyCounts(): ReconcileProviderCounts {
  return { scanned: 0, refreshed: 0, drifted: 0, skipped: 0, errors: 0 };
}

function enabledRailProviders(): string[] {
  const enabled = new Set(enabledProviders().map((descriptor) => descriptor.id));
  return RAIL_PROVIDERS.filter((id) => enabled.has(id));
}

export class ReconcileService {
  async sweep(input: { actorId?: string | null; ipAddress?: string | null } = {}): Promise<ReconcileSweepResult> {
    const batch = config.RAIL_RECONCILE_BATCH;
    const providers: Record<string, ReconcileProviderCounts> = {};
    const totals = emptyCounts();

    for (const provider of enabledRailProviders()) {
      const counts = emptyCounts();
      providers[provider] = counts;
      if (isCircuitOpen(provider)) {
        const open = await railOrdersRepo.listOpen(provider, batch);
        counts.scanned = open.length;
        counts.skipped = open.length;
        totals.scanned += open.length;
        totals.skipped += open.length;
        continue;
      }

      const orders = await railOrdersRepo.listOpen(provider, batch);
      for (const order of orders) {
        counts.scanned += 1;
        totals.scanned += 1;
        try {
          const beforeStatus = order.status;
          const beforeRefund = order.refundTxHash;
          const updated = await railService.refreshOrder(order.id);
          counts.refreshed += 1;
          totals.refreshed += 1;
          if (updated.status !== beforeStatus || updated.refundTxHash !== beforeRefund) {
            counts.drifted += 1;
            totals.drifted += 1;
          }
        } catch (error) {
          counts.errors += 1;
          totals.errors += 1;
          log.warn(
            { err: error, provider, railOrderId: order.id },
            'rail_reconcile_order_failed',
          );
        }
      }
    }

    if (enabledProviders().some((descriptor) => descriptor.id === 'privy')) {
      const counts = emptyCounts();
      providers.privy = counts;
      if (isCircuitOpen('privy')) {
        const open = await walletActionsRepo.listOpen('privy', batch);
        counts.scanned = open.length;
        counts.skipped = open.length;
        totals.scanned += open.length;
        totals.skipped += open.length;
      } else {
        const actions = await walletActionsRepo.listOpen('privy', batch);
        for (const action of actions) {
          counts.scanned += 1;
          totals.scanned += 1;
          try {
            await enqueueWalletActionPoll(action);
            counts.refreshed += 1;
            totals.refreshed += 1;
          } catch (error) {
            counts.errors += 1;
            totals.errors += 1;
            log.warn(
              { err: error, walletActionId: action.id },
              'rail_reconcile_wallet_action_failed',
            );
          }
        }
      }
    }

    if (enabledProviders().some((descriptor) => descriptor.id === 'n3xt')) {
      const counts = emptyCounts();
      providers.n3xt = counts;
      try {
        const { businessPaymentsService } = await import('./business-payments.service.js');
        const result = await businessPaymentsService.reconcileSweep();
        counts.scanned = result.scanned;
        counts.refreshed = result.refreshed;
        counts.drifted = result.drifted;
        counts.skipped = result.skipped;
        counts.errors = result.errors;
        totals.scanned += result.scanned;
        totals.refreshed += result.refreshed;
        totals.drifted += result.drifted;
        totals.skipped += result.skipped;
        totals.errors += result.errors;
      } catch (error) {
        counts.errors += 1;
        totals.errors += 1;
        log.warn({ err: error }, 'n3xt_reconcile_failed');
      }
    }

    await auditService.record({
      actorType: input.actorId ? 'admin' : 'system',
      actorId: input.actorId ?? 'reconcile-sweep',
      action: 'reconcile.sweep',
      resourceType: 'rail_orders',
      ipAddress: input.ipAddress ?? null,
      changes: {
        scanned: totals.scanned,
        refreshed: totals.refreshed,
        drifted: totals.drifted,
        skipped: totals.skipped,
        errors: totals.errors,
        providers: Object.keys(providers),
      },
    });

    log.info(totals, 'rail_reconcile_sweep');
    return { ...totals, providers };
  }
}

export const reconcileService = new ReconcileService();
