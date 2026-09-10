import { randomUUID } from 'node:crypto';
import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { isStubMode } from '../../lib/adapter-mode.js';
import { hashApiKey } from '../../lib/crypto.js';
import { deriveRequiredActions } from '../../lib/session-response.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import { bankLinksRepo } from '../../db/repositories/bank-links.repo.js';
import { complianceRepo } from '../../db/repositories/compliance.repo.js';
import { auditRepo } from '../../db/repositories/audit.repo.js';
import { integratorWebhooksRepo } from '../../db/repositories/integrator-webhooks.repo.js';
import { integratorsRepo } from '../../db/repositories/integrators.repo.js';
import { ledgerRepo } from '../../db/repositories/ledger.repo.js';
import { namedAccountsRepo } from '../../db/repositories/named-accounts.repo.js';
import { ordersRepo } from '../../db/repositories/orders.repo.js';
import { paymentAuthorisationsRepo } from '../../db/repositories/payment-authorisations.repo.js';
import { quotesRepo } from '../../db/repositories/quotes.repo.js';
import { sessionsRepo } from '../../db/repositories/sessions.repo.js';
import { transfersRepo } from '../../db/repositories/transfers.repo.js';
import { walletsRepo } from '../../db/repositories/wallets.repo.js';
import { webhooksRepo } from '../../db/repositories/webhooks.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../../db/seed.js';
import { AppError } from '../../errors/app.error.js';
import { handleBankAggregatorWebhook, processBankAggregatorInbox } from '../../services/bank-aggregator-webhook.service.js';
import { handleBcbWebhook, processBcbInbox } from '../../services/bcb-webhook.service.js';
import { handleLydiamWebhook, processLydiamInbox } from '../../services/lydiam-webhook.service.js';
import { sessionService } from '../../services/session.service.js';
import { handleSumsubWebhook, processSumsubInbox } from '../../services/sumsub-webhook.service.js';
import { ComplianceSubmissionStatus, SessionDirection } from '../../types/index.js';

const createSessionSchema = z.object({
  direction: z.enum(['off_ramp', 'on_ramp', 'wallet_to_wallet']),
  source_asset: z.string().min(1).optional(),
  target_asset: z.string().min(1).optional(),
  amount: z.string().optional(),
  currency: z.string().length(3).optional(),
  corridor: z.string().optional(),
  integrator_user_id: z.string().optional(),
  account_id: z.string().uuid().optional(),
});

/** Demo console must advance even when QUEUE_ENABLED and no worker is running. */
async function flushDemoInbox(
  provider: 'sumsub' | 'lydiam' | 'bcb' | 'bank',
  result: { inboxId: string; queued?: boolean },
): Promise<void> {
  if (!result.queued) {
    return;
  }
  switch (provider) {
    case 'sumsub':
      await processSumsubInbox(result.inboxId);
      break;
    case 'lydiam':
      await processLydiamInbox(result.inboxId);
      break;
    case 'bcb':
      await processBcbInbox(result.inboxId);
      break;
    case 'bank':
      await processBankAggregatorInbox(result.inboxId);
      break;
  }
}

const sessionIdParams = z.object({
  id: z.string().uuid(),
});

const simulateParams = z.object({
  id: z.string().uuid(),
  action: z.enum([
    'kyc-approved',
    'pack-approved',
    'compliance-cleared',
    'fiat-deposit',
    'payout-completed',
    'funding-completed',
    'crypto-sent',
    'xrpl-broadcast',
  ]),
});

function assertDevDemoAllowed(): void {
  if (config.NODE_ENV === 'production' || !isStubMode()) {
    throw new AppError(
      'forbidden',
      'Dev demo routes are only available when NODE_ENV!=production and ADAPTER_MODE=stub',
      403,
    );
  }
}

async function resolveDevIntegratorId(): Promise<string> {
  await seedDevIntegrator();
  const integrator = await integratorsRepo.findByApiKeyHash(hashApiKey(DEV_INTEGRATOR.apiKey));
  if (!integrator) {
    throw new AppError('integrator_missing', 'Dev integrator could not be seeded', 500);
  }
  return integrator.id;
}

function defaultAssets(direction: 'off_ramp' | 'on_ramp' | 'wallet_to_wallet'): {
  source: string;
  target: string;
} {
  if (direction === 'on_ramp') {
    return { source: 'USD', target: 'RLUSD' };
  }
  if (direction === 'wallet_to_wallet') {
    return { source: 'RLUSD', target: 'RLUSD' };
  }
  return { source: 'RLUSD', target: 'USD' };
}

function serializeDate(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export const devDemoRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/sessions', async (request, reply) => {
    assertDevDemoAllowed();
    const body = parseBody(createSessionSchema, request.body ?? {});
    const integratorId = await resolveDevIntegratorId();
    const assets = defaultAssets(body.direction);
    const direction =
      body.direction === 'on_ramp'
        ? SessionDirection.OnRamp
        : body.direction === 'wallet_to_wallet'
          ? SessionDirection.WalletToWallet
          : SessionDirection.OffRamp;

    const result = await sessionService.createSession({
      integratorId,
      integratorUserId: body.integrator_user_id ?? `demo_${body.direction}_${randomUUID().slice(0, 8)}`,
      direction,
      sourceAsset: body.source_asset ?? assets.source,
      targetAsset: body.target_asset ?? assets.target,
      amountNumeric: body.amount ?? (direction === SessionDirection.WalletToWallet ? undefined : '1000.00'),
      amountCurrency: body.currency ?? 'USD',
      corridor: body.corridor,
      idempotencyKey: randomUUID(),
      metadata: { demo: true },
      accountId: body.account_id,
    });

    return reply.status(201).send({
      ...result.responseBody,
      client_token: result.clientToken,
      user_id: result.session.userId,
    });
  });

  app.get('/sessions/:id/debug', async (request, reply) => {
    assertDevDemoAllowed();
    const { id: sessionId } = parseParams(sessionIdParams, request.params);
    const session = await sessionsRepo.findById(sessionId);
    if (!session) {
      throw new AppError('session_not_found', 'Session not found', 404);
    }

    const [
      kyc,
      submission,
      namedAccount,
      wallets,
      bankLinks,
      quote,
      order,
      transfer,
      ledger,
      webhooks,
      auditLogs,
      outboundDeliveries,
    ] = await Promise.all([
      complianceRepo.findKycProfileByUserId(session.userId),
      complianceRepo.findLatestSubmissionByUserId(session.userId),
      namedAccountsRepo.findByAccountId(session.accountId),
      walletsRepo.findByAccountId(session.accountId),
      bankLinksRepo.findByAccountId(session.accountId),
      quotesRepo.findActiveBySessionId(sessionId),
      ordersRepo.findBySessionId(sessionId),
      transfersRepo.findBySessionId(sessionId),
      ledgerRepo.findBySessionId(sessionId),
      webhooksRepo.listRecentForSession(sessionId, 40),
      auditRepo.findRecentForSession(sessionId, 40),
      integratorWebhooksRepo.listRecentForSession(sessionId, 20),
    ]);

    const paymentAuth = order ? await paymentAuthorisationsRepo.findByOrderId(order.id) : null;

    return reply.status(200).send({
      session: {
        id: session.id,
        user_id: session.userId,
        account_id: session.accountId,
        integrator_id: session.integratorId,
        direction: session.direction,
        state: session.state,
        sub_status: session.subStatus ?? {},
        required_actions: deriveRequiredActions(session.state, session.direction, session.subStatus),
        source_asset: session.sourceAsset,
        target_asset: session.targetAsset,
        amount: session.amountNumeric,
        currency: session.amountCurrency,
        corridor: session.corridor,
        metadata: session.metadata,
        created_at: session.createdAt.toISOString(),
        updated_at: session.updatedAt.toISOString(),
      },
      kyc: kyc
        ? {
            status: kyc.status,
            level: kyc.level,
            sumsub_applicant_id: kyc.sumsubApplicantId,
          }
        : null,
      compliance_submission: submission
        ? {
            id: submission.id,
            partner: submission.partner,
            external_ref: submission.externalRef,
            status: submission.status,
          }
        : null,
      named_account: namedAccount
        ? {
            id: namedAccount.id,
            account_identifier: namedAccount.accountIdentifier,
            currency: namedAccount.currency,
            status: namedAccount.status,
            bcb_correlation_id: namedAccount.bcbCorrelationId,
          }
        : null,
      wallets: wallets.map((w) => ({
        id: w.id,
        address: w.address,
        chain: w.chain,
        asset: w.asset,
      })),
      bank_links: bankLinks.map((b) => ({
        id: b.id,
        provider: b.provider,
        status: b.status,
        masked_account_number: b.maskedAccountNumber,
      })),
      active_quote: quote
        ? {
            quote_id: quote.id,
            status: quote.status,
            desk_rate: quote.deskRate,
            fiat_amount: quote.fiatAmount,
            crypto_amount: quote.cryptoAmount,
            expires_at: quote.expiresAt.toISOString(),
          }
        : null,
      order: order
        ? {
            order_id: order.id,
            status: order.status,
            provider_order_id: order.providerOrderId,
            compliance_status: order.complianceStatus,
            programme_deposit_address: order.programmeDepositAddress,
            tx_hash: order.txHash,
            fiat_amount: order.fiatAmount,
            crypto_amount: order.cryptoAmount,
          }
        : null,
      payment_authorisation: paymentAuth
        ? {
            id: paymentAuth.id,
            payment_intent_id: paymentAuth.paymentIntentId,
            status: paymentAuth.status,
            amount: paymentAuth.amount,
            currency: paymentAuth.currency,
            provider: paymentAuth.provider,
          }
        : null,
      transfer: transfer
        ? {
            id: transfer.id,
            status: transfer.status,
            amount: transfer.amount,
            asset: transfer.asset,
            tx_hash: transfer.txHash,
          }
        : null,
      ledger_events: ledger.map((e) => ({
        id: e.id,
        event_type: e.eventType,
        asset: e.asset,
        amount: e.amount,
        direction: e.direction,
        counterparty: e.counterparty,
        reference_id: e.referenceId,
        order_id: e.orderId,
        transfer_id: e.transferId,
        tx_hash: e.txHash,
        status: e.status,
        metadata: e.metadata,
        created_at: e.createdAt.toISOString(),
      })),
      inbound_webhooks: webhooks.map((w) => ({
        id: w.id,
        source: w.source,
        external_event_id: w.externalEventId,
        signature_verified: w.signatureVerified,
        processed_at: serializeDate(w.processedAt),
        created_at: w.createdAt.toISOString(),
        payload: w.payload,
      })),
      audit_logs: auditLogs.map((a) => ({
        id: a.id,
        actor_type: a.actorType,
        actor_id: a.actorId,
        action: a.action,
        resource_type: a.resourceType,
        resource_id: a.resourceId,
        changes: a.changes,
        created_at: a.createdAt.toISOString(),
      })),
      outbound_webhooks: outboundDeliveries.map((d) => ({
        id: d.id,
        event_type: d.eventType,
        status: d.status,
        attempts: d.attempts,
        response_code: d.responseCode,
        last_error: d.lastError,
        idempotency_key: d.idempotencyKey,
        created_at: d.createdAt.toISOString(),
        last_attempt_at: serializeDate(d.lastAttemptAt),
      })),
    });
  });

  app.post('/sessions/:id/simulate/:action', async (request, reply) => {
    assertDevDemoAllowed();
    const { id: sessionId, action } = parseParams(simulateParams, request.params);
    const session = await sessionsRepo.findById(sessionId);
    if (!session) {
      throw new AppError('session_not_found', 'Session not found', 404);
    }

    const order = await ordersRepo.findBySessionId(sessionId);
    const namedAccount = await namedAccountsRepo.findByAccountId(session.accountId);
    const kyc = await complianceRepo.findKycProfileByUserId(session.userId);
    const paymentAuth = order ? await paymentAuthorisationsRepo.findByOrderId(order.id) : null;

    let payload: Record<string, unknown>;
    // Most actions push a webhook through the inbox; the XRPL transfer action
    // only mints a hash for the operator to paste into the widget.
    let result: { inboxId: string; queued: boolean } | { tx_hash: string };

    switch (action) {
      case 'kyc-approved': {
        const applicantId =
          kyc?.sumsubApplicantId ??
          `sumsub-stub-${session.userId.replace(/-/g, '').slice(0, 12)}`;
        payload = {
          type: 'applicantReviewed',
          applicantId,
          externalUserId: session.userId,
          correlationId: `demo-kyc-${randomUUID()}`,
          reviewResult: { reviewAnswer: 'GREEN' },
          fixedInfo: {
            firstName: 'Sam',
            lastName: 'Demo',
            dob: '1990-05-15',
            nationality: 'US',
            addressLine1: '1 Echo Way',
            city: 'New York',
            postcode: '10001',
            country: 'US',
          },
        };
        const rawBody = JSON.stringify(payload);
        result = await handleSumsubWebhook(rawBody, payload, undefined);
        await flushDemoInbox('sumsub', result);
        break;
      }

      case 'pack-approved': {
        const submission = await complianceRepo.findLatestSubmissionByUserId(session.userId);
        if (!submission?.externalRef) {
          throw new AppError(
            'prerequisite_missing',
            'Compliance submission is required before pack-approved — approve KYC first',
            422,
          );
        }
        const lydiamPayload = {
          event_type: 'compliance_submission_updated',
          external_ref: submission.externalRef,
          status: ComplianceSubmissionStatus.Approved,
        };
        payload = lydiamPayload;
        result = await handleLydiamWebhook(lydiamPayload);
        await flushDemoInbox('lydiam', result);
        break;
      }

      case 'compliance-cleared': {
        if (!order?.providerOrderId) {
          throw new AppError(
            'prerequisite_missing',
            'Order with provider_order_id is required before compliance-cleared',
            422,
          );
        }
        const lydiamPayload = {
          event_type: 'order_compliance_cleared',
          provider_order_id: order.providerOrderId,
        };
        payload = lydiamPayload;
        result = await handleLydiamWebhook(lydiamPayload);
        await flushDemoInbox('lydiam', result);
        // Always apply locally too: idempotent, and heals sessions stuck after an
        // earlier click that only enqueued a BullMQ job with no worker running.
        const { simulateComplianceCleared } = await import(
          '../../queue/processors/order-status.processor.js'
        );
        await simulateComplianceCleared(order.providerOrderId);
        break;
      }

      case 'fiat-deposit': {
        if (!namedAccount?.accountIdentifier) {
          throw new AppError(
            'prerequisite_missing',
            'Named fiat account is required before fiat-deposit',
            422,
          );
        }
        const amount = Number(order?.fiatAmount ?? session.amountNumeric ?? '1000');
        const currency = namedAccount.currency || session.amountCurrency || 'USD';
        const correlation =
          namedAccount.bcbCorrelationId ?? `echo-${session.userId.slice(0, 8)}`;
        payload = {
          transactions: [
            {
              id: `bcb-demo-${randomUUID().slice(0, 8)}`,
              amount_actual: amount,
              currency,
              credit: true,
              iban: namedAccount.accountIdentifier,
              reference: correlation,
            },
          ],
        };
        const rawBody = JSON.stringify(payload);
        result = await handleBcbWebhook(rawBody, payload, 'test');
        await flushDemoInbox('bcb', result);
        break;
      }

      case 'payout-completed':
      case 'funding-completed': {
        // Both directions require a user payment authorisation (Plaid Transfer).
        // On-ramp: TRANSFER_COMPLETED → Funded, then BCB VA credit → programme submit.
        // Off-ramp: TRANSFER_COMPLETED → Settled/Completed after fill.
        if (!paymentAuth?.paymentIntentId) {
          throw new AppError(
            'prerequisite_missing',
            'Payment authorisation is required — start bank payout / payment auth in the widget first',
            422,
          );
        }

        const transferPayload = {
          webhook_type: 'TRANSFER',
          webhook_code: 'TRANSFER_COMPLETED',
          transfer_id: paymentAuth.paymentIntentId,
        };
        payload = transferPayload;
        result = await handleBankAggregatorWebhook(
          JSON.stringify(transferPayload),
          transferPayload,
          undefined,
        );
        await flushDemoInbox('bank', result);

        if (action === 'funding-completed' && session.direction === SessionDirection.OnRamp) {
          if (!namedAccount?.accountIdentifier) {
            throw new AppError(
              'prerequisite_missing',
              'Named fiat account is required before funding-completed',
              422,
            );
          }
          const amount = Number(order?.fiatAmount ?? session.amountNumeric ?? '1000');
          const currency = namedAccount.currency || session.amountCurrency || 'USD';
          const correlation =
            namedAccount.bcbCorrelationId ?? `echo-${session.userId.slice(0, 8)}`;
          const bcbPayload = {
            transactions: [
              {
                id: `bcb-funding-${randomUUID().slice(0, 8)}`,
                amount_actual: amount,
                currency,
                credit: true,
                iban: namedAccount.accountIdentifier,
                reference: correlation,
              },
            ],
          };
          payload = { payment_auth: transferPayload, bcb_deposit: bcbPayload };
          result = await handleBcbWebhook(JSON.stringify(bcbPayload), bcbPayload, 'test');
          await flushDemoInbox('bcb', result);
        }
        break;
      }

      case 'xrpl-broadcast': {
        // Simulates the user's wallet broadcasting the W2W transaction on
        // XRPL. The resulting hash must be pasted into the widget's confirm
        // step, where it is verified against the simulated ledger with the
        // same checks as the live RPC path.
        const transfer = await transfersRepo.findBySessionId(sessionId);
        if (!transfer) {
          throw new AppError(
            'prerequisite_missing',
            'Start the transfer in the widget before broadcasting',
            422,
          );
        }
        const [sourceWallet, destinationWallet] = await Promise.all([
          walletsRepo.findById(transfer.sourceWalletId),
          walletsRepo.findById(transfer.destinationWalletId),
        ]);
        if (!sourceWallet || !destinationWallet) {
          throw new AppError('prerequisite_missing', 'Transfer wallets not found', 422);
        }
        const { submitStubXrplTransaction } = await import('../../adapters/xrpl-monitor.adapter.js');
        const txHash = submitStubXrplTransaction({
          source: sourceWallet.address,
          destination: destinationWallet.address,
          amount: transfer.amount,
          asset: transfer.asset,
        });
        payload = {
          simulated_xrpl_transaction: {
            hash: txHash,
            Account: sourceWallet.address,
            Destination: destinationWallet.address,
            DeliverMax: { value: transfer.amount, currency: transfer.asset },
            TransactionResult: 'tesSUCCESS',
          },
        };
        result = { tx_hash: txHash };
        break;
      }

      case 'crypto-sent': {
        if (!order?.providerOrderId) {
          throw new AppError(
            'prerequisite_missing',
            'Order with provider_order_id is required before crypto-sent',
            422,
          );
        }
        const cryptoPayload = {
          event_type: 'crypto_sent',
          provider_order_id: order.providerOrderId,
          tx_hash: `DEMOCRYPTO${randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase()}`,
        };
        payload = cryptoPayload;
        result = await handleLydiamWebhook(cryptoPayload);
        await flushDemoInbox('lydiam', result);
        // Heal: prior clicks may have enqueued only (no worker) or been deduped.
        const { processCryptoSent } = await import(
          '../../queue/processors/crypto-sent.processor.js'
        );
        await processCryptoSent({
          providerOrderId: order.providerOrderId,
          txHash: cryptoPayload.tx_hash,
        });
        break;
      }

      default:
        throw new AppError('invalid_action', `Unknown action: ${action}`, 400);
    }

    return reply.status(200).send({
      action,
      session_id: sessionId,
      payload,
      result,
    });
  });
};
