/**
 * Operator reads and GET-only mutations. Authorization lives in admin-auth
 * middleware. Every write is audited. There is no force-confirm, retry-create,
 * or cancel-that-reposts (rule 17 / 29).
 */
import { enabledProviders } from '../adapters/registry.js';
import { config } from '../config/index.js';
import { formatMoney } from '../domain/money.js';
import { auditRepo } from '../db/repositories/audit.repo.js';
import { integratorsRepo } from '../db/repositories/integrators.repo.js';
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { webhooksRepo, type WebhookInboxRecord } from '../db/repositories/webhooks.repo.js';
import { NotFoundError } from '../errors/app.error.js';
import { listCircuitSnapshots } from '../lib/circuit-breaker.js';
import { auditService } from './audit.service.js';
import { reconcileService, type ReconcileSweepResult } from './reconcile.service.js';
import { railService } from './rail.service.js';
import type { AuditLog, EchoSession, RailOrder } from '../types/index.js';
import { MovementStatus } from '../types/index.js';

function providerIds(): string[] {
  const enabled = enabledProviders().map((descriptor) => descriptor.id);
  return enabled.length > 0 ? [...enabled] : ['privy', 'honeycoin', 'avenia', 'onmeta'];
}

export class AdminService {
  async overview() {
    const [openRailOrders, webhooks, audit, sessions] = await Promise.all([
      railOrdersRepo.countOpen(),
      webhooksRepo.listRecent(8),
      auditRepo.listRecent(8),
      sessionsRepo.listRecent(8),
    ]);

    return {
      open_rail_orders: openRailOrders,
      recent_webhooks: webhooks.map(toWebhookView),
      recent_audit: audit.map(toAuditView),
      recent_sessions: sessions.map(toSessionView),
      circuits: listCircuitSnapshots(providerIds()),
      environment: safeEnvironment(),
      privy_checklist: privyChecklist(),
    };
  }

  async listRailOrders(input: {
    provider?: string;
    status?: MovementStatus;
    limit: number;
  }) {
    const orders = await railOrdersRepo.listFiltered(input);
    return { items: orders.map(toRailOrderView) };
  }

  async listWebhooks(limit: number) {
    const items = await webhooksRepo.listRecent(limit);
    return { items: items.map(toWebhookView) };
  }

  async listAudit(limit: number) {
    const items = await auditRepo.listRecent(limit);
    return { items: items.map(toAuditView) };
  }

  async listSessions(limit: number) {
    const items = await sessionsRepo.listRecent(limit);
    return { items: items.map(toSessionView) };
  }

  async listIntegrators() {
    const items = await integratorsRepo.listSummaries();
    return {
      items: items.map((integrator) => ({
        id: integrator.id,
        name: integrator.name,
        status: integrator.status,
        created_at: integrator.createdAt.toISOString(),
      })),
      note: 'Integrator credentials are created via server provisioning. Secrets are never shown here, and this page cannot rotate keys.',
    };
  }

  async settings() {
    return {
      environment: safeEnvironment(),
      circuits: listCircuitSnapshots(providerIds()),
      privy_checklist: privyChecklist(),
    };
  }

  async reconcile(input: {
    actorId: string;
    ipAddress: string | null;
  }): Promise<ReconcileSweepResult> {
    return reconcileService.sweep({ actorId: input.actorId, ipAddress: input.ipAddress });
  }

  async refreshRailOrder(input: {
    orderId: string;
    actorId: string;
    ipAddress: string | null;
  }) {
    const existing = await railOrdersRepo.findById(input.orderId);
    if (!existing) {
      throw new NotFoundError('Rail order was not found');
    }
    const updated = await railService.refreshOrder(input.orderId);
    await auditService.record({
      actorType: 'admin',
      actorId: input.actorId,
      action: 'admin.rail_order.refresh',
      resourceType: 'rail_order',
      resourceId: updated.id,
      ipAddress: input.ipAddress,
      changes: { from: existing.status, to: updated.status, provider: updated.provider },
    });
    return { order: toRailOrderView(updated) };
  }
}

function toRailOrderView(order: RailOrder) {
  return {
    id: order.id,
    provider: order.provider,
    direction: order.direction,
    corridor: order.corridor,
    status: order.status,
    provider_status: order.providerStatus,
    fiat_amount: formatMoney(order.fiat),
    fiat_currency: order.fiat.asset,
    asset: order.asset,
    chain: order.chain,
    failure_reason: order.failureReason,
    refund_tx_hash: order.refundTxHash,
    provider_ref: order.providerRef,
    settlement_mode: order.settlementMode,
    settlement_address: order.settlementAddress,
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
  };
}

function toWebhookView(record: WebhookInboxRecord) {
  return {
    id: record.id,
    source: record.source,
    signature_verified: record.signatureVerified,
    external_event_id: record.externalEventId,
    processed_at: record.processedAt?.toISOString() ?? null,
    created_at: record.createdAt.toISOString(),
  };
}

function toAuditView(row: AuditLog) {
  return {
    id: row.id,
    actor_type: row.actorType,
    actor_id: row.actorId,
    action: row.action,
    resource_type: row.resourceType,
    resource_id: row.resourceId,
    created_at: row.createdAt.toISOString(),
  };
}

function toSessionView(session: EchoSession) {
  return {
    id: session.id,
    direction: session.direction,
    state: session.state,
    account_id: session.accountId,
    created_at: session.createdAt.toISOString(),
  };
}

function safeEnvironment() {
  return {
    node_env: config.NODE_ENV,
    adapter_mode: config.ADAPTER_MODE,
    queue_enabled: config.QUEUE_ENABLED,
    enabled_providers: config.ENABLED_PROVIDERS,
    enabled_chains: config.ENABLED_CHAINS,
    primary_chain: config.PRIMARY_CHAIN,
    admin_api_configured: Boolean(config.ADMIN_API_KEY),
  };
}

function privyChecklist() {
  return {
    privy_enabled: config.ENABLED_PROVIDERS.includes('privy'),
    verification_key_configured: Boolean(config.PRIVY_VERIFICATION_KEY),
    webhook_secret_configured: Boolean(config.PRIVY_WEBHOOK_SECRET),
    authorization_key_configured: Boolean(config.PRIVY_AUTHORIZATION_KEY),
    notes: [
      'Allowed domains, HttpOnly cookies, and IP allowlists are owned in the Privy Dashboard — Echo has no API to read them.',
      'MFA is Privy-owned. Rheza does not store TOTP or device inventory.',
      'Rotate PRIVY_AUTHORIZATION_KEY on a 90–180 day ops cadence. Rheza does not auto-rotate it.',
    ],
  };
}

export const adminService = new AdminService();
