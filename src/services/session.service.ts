import { AccountAccessRole, EchoSession, SessionDirection, SessionState } from '../types/index.js';
import { AppError } from '../errors/app.error.js';
import { signClientToken } from '../lib/jwt.js';
import {
  inferCorridor,
  initialSessionState,
  initialSubStatus,
  toClientSessionResponse,
  toCreateSessionResponse,
  toWalletClientPayload,
  type ClientSessionApiResponse,
} from '../lib/session-response.js';
import { parseSettlementConfig, toPublicSettlementView, toStoredSettlement } from '../domain/settlement.js';
import type { SettlementInput } from '../domain/settlement.js';
import { complianceRepo } from '../db/repositories/compliance.repo.js';
import { namedAccountsRepo } from '../db/repositories/named-accounts.repo.js';
import { ordersRepo } from '../db/repositories/orders.repo.js';
import { quotesRepo } from '../db/repositories/quotes.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { usersRepo } from '../db/repositories/users.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { accountsRepo } from '../db/repositories/accounts.repo.js';
import { TransitionReason } from '../domain/session-state-machine.js';
import { accountService } from './account.service.js';
import { auditService } from './audit.service.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { webhookDispatcherService } from './webhook-dispatcher.service.js';

export interface CreateSessionInput {
  integratorId: string;
  integratorUserId: string;
  direction: SessionDirection;
  sourceAsset: string;
  targetAsset: string;
  amountNumeric?: string;
  amountCurrency?: string;
  corridor?: string;
  metadata?: Record<string, unknown>;
  idempotencyKey: string;
  accountId?: string;
  settlement?: SettlementInput;
}

export interface CreateSessionResult {
  session: EchoSession;
  clientToken: string;
  responseBody: ReturnType<typeof toCreateSessionResponse>;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export class SessionService {
  async createSession(input: CreateSessionInput): Promise<CreateSessionResult> {
    const existing = await sessionsRepo.findByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      if (existing.integratorId !== input.integratorId) {
        throw new SessionError('forbidden', 'Idempotency key belongs to another integrator', 403);
      }
      const clientToken = await signClientToken({
        sessionId: existing.id,
        userId: existing.userId,
        integratorId: existing.integratorId,
        clientTokenVersion: existing.clientTokenVersion,
      });
      const responseBody = toCreateSessionResponse(existing, clientToken);
      return { session: existing, clientToken, responseBody };
    }

    const user = await usersRepo.upsert({
      integratorId: input.integratorId,
      integratorUserId: input.integratorUserId,
    });

    const personal = await accountService.ensurePersonalAccount(user.id, input.integratorId);
    let accountId = personal.id;
    if (input.accountId) {
      await accountService.requireAccess(user.id, input.accountId, AccountAccessRole.Viewer);
      const account = await accountService.requireIntegratorAccount(input.integratorId, input.accountId);
      accountId = account.id;
    }

    const corridor = inferCorridor(input.amountCurrency ?? 'USD', input.corridor);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const state = initialSessionState(input.direction);
    const subStatus = initialSubStatus(input.direction);
    const metadata = buildSessionMetadata(input.metadata, input.settlement);

    const session = await sessionsRepo.create({
      integratorId: input.integratorId,
      userId: user.id,
      accountId,
      direction: input.direction,
      sourceAsset: input.sourceAsset,
      targetAsset: input.targetAsset,
      amountNumeric: input.amountNumeric ?? null,
      amountCurrency: input.amountCurrency ?? null,
      state,
      subStatus,
      corridor,
      metadata,
      idempotencyKey: input.idempotencyKey,
      expiresAt,
    });

    const clientToken = await signClientToken({
      sessionId: session.id,
      userId: session.userId,
      integratorId: session.integratorId,
      clientTokenVersion: session.clientTokenVersion,
    });

    const responseBody = toCreateSessionResponse(session, clientToken);
    await auditService.record({
      actorType: 'integrator',
      actorId: input.integratorId,
      action: 'session.created',
      resourceType: 'session',
      resourceId: session.id,
      changes: {
        direction: session.direction,
        state: session.state,
        user_id: session.userId,
        corridor: session.corridor,
      },
    });
    await webhookDispatcherService.dispatch(input.integratorId, {
      eventType: 'created',
      sessionId: session.id,
      data: { integrator_user_id: input.integratorUserId },
      timestamp: new Date(),
    });
    return { session, clientToken, responseBody };
  }

  async getSession(sessionId: string, integratorId: string): Promise<EchoSession | null> {
    const session = await sessionsRepo.findById(sessionId);
    if (!session || session.integratorId !== integratorId) {
      return null;
    }
    return session;
  }

  async getSessionWithUser(
    sessionId: string,
    integratorId: string,
  ): Promise<{ session: EchoSession; integratorUserId: string } | null> {
    const session = await this.getSession(sessionId, integratorId);
    if (!session) {
      return null;
    }
    const user = await usersRepo.findById(session.userId);
    if (!user) {
      return null;
    }
    return { session, integratorUserId: user.integratorUserId };
  }

  async getClientSessionView(
    sessionId: string,
    userId: string,
    integratorId: string,
    clientToken: string,
  ): Promise<ReturnType<typeof toClientSessionResponse> | null> {
    const session = await sessionsRepo.findById(sessionId);
    if (!session || session.userId !== userId || session.integratorId !== integratorId) {
      return null;
    }

    const [user, kycProfile, namedAccount, wallets, activeQuote, activeOrder, account] = await Promise.all([
      usersRepo.findById(userId),
      complianceRepo.findKycProfileByUserId(userId),
      namedAccountsRepo.findByAccountId(session.accountId),
      walletsRepo.findByAccountId(session.accountId),
      quotesRepo.findActiveBySessionId(sessionId),
      ordersRepo.findBySessionId(sessionId),
      accountsRepo.findById(session.accountId),
    ]);

    return toClientSessionResponse({
      session,
      clientToken,
      integratorUserId: user?.integratorUserId,
      account: account
        ? {
            id: account.id,
            type: account.type,
            display_name: account.displayName,
          }
        : null,
      kyc: {
        level: kycProfile?.level ?? null,
        status: kycProfile?.status ?? null,
      },
      namedAccount: namedAccount
        ? {
            id: namedAccount.id,
            account_identifier: namedAccount.accountIdentifier,
            currency: namedAccount.currency,
            provider: namedAccount.provider,
            status: namedAccount.status,
            // A named account's fiat balance is not the embedded wallet's
            // ERC-20 balance. Do not fabricate one; clients use /balances.
            available_balance: null,
            pending_balance: null,
            payment_reference:
              namedAccount.bcbCorrelationId ??
              `ECHO-${namedAccount.id.replace(/-/g, '').slice(0, 10).toUpperCase()}`,
          }
        : null,
      wallets,
      activeQuote: activeQuote
        ? {
            quote_id: activeQuote.id,
            status: activeQuote.status,
            expires_at: activeQuote.expiresAt.toISOString(),
            fiat_amount: activeQuote.fiatAmount,
            crypto_amount: activeQuote.cryptoAmount,
            desk_rate: activeQuote.deskRate,
          }
        : null,
      activeOrder: activeOrder
        ? {
            order_id: activeOrder.id,
            status: activeOrder.status,
            compliance_status: activeOrder.complianceStatus,
            programme_deposit_address: activeOrder.programmeDepositAddress,
            tx_hash: activeOrder.txHash,
          }
        : null,
      });
  }

  /**
   * Account home for a platform JWT. There is no ramp session; money moves on
   * `/v1/client/accounts/:accountId/*` instead.
   */
  async getPlatformHomeView(
    userId: string,
    integratorId: string,
    accountId: string,
  ): Promise<ClientSessionApiResponse | null> {
    const [user, kycProfile, namedAccount, wallets, account] = await Promise.all([
      usersRepo.findById(userId),
      complianceRepo.findKycProfileByUserId(userId),
      namedAccountsRepo.findByAccountId(accountId),
      walletsRepo.findByAccountId(accountId),
      accountsRepo.findById(accountId),
    ]);

    if (!user || user.integratorId !== integratorId) {
      return null;
    }
    if (!account || account.integratorId !== integratorId) {
      return null;
    }

    const now = new Date();
    return {
      session_id: '',
      client_token: '',
      state: SessionState.Onboarding,
      status: SessionState.Onboarding,
      sub_status: {},
      required_actions: [],
      created_at: account.createdAt.toISOString(),
      settlement: toPublicSettlementView(null, 'none'),
      integrator_user_id: user.integratorUserId,
      account_id: account.id,
      direction: SessionDirection.OnRamp,
      source_asset: 'USD',
      target_asset: 'USDC',
      amount: null,
      currency: null,
      corridor: 'US',
      metadata: {},
      expires_at: now.toISOString(),
      updated_at: account.updatedAt.toISOString(),
      account: {
        id: account.id,
        type: account.type,
        display_name: account.displayName,
      },
      kyc: {
        level: kycProfile?.level ?? null,
        status: kycProfile?.status ?? null,
      },
      named_account: namedAccount
        ? {
            id: namedAccount.id,
            account_identifier: namedAccount.accountIdentifier,
            currency: namedAccount.currency,
            provider: namedAccount.provider,
            status: namedAccount.status,
            available_balance: null,
            pending_balance: null,
            payment_reference:
              namedAccount.bcbCorrelationId ??
              `ECHO-${namedAccount.id.replace(/-/g, '').slice(0, 10).toUpperCase()}`,
          }
        : null,
      wallets: wallets.map(toWalletClientPayload),
      active_quote: null,
      active_order: null,
    };
  }

  async transitionState(
    sessionId: string,
    newState: SessionState,
    reason: TransitionReason = 'manual_admin',
  ): Promise<EchoSession> {
    return sessionStateMachine.transition(sessionId, newState, reason);
  }

  async switchSessionAccount(input: {
    sessionId: string;
    userId: string;
    accountId: string;
  }): Promise<EchoSession> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session || session.userId !== input.userId) {
      throw new SessionError('session_not_found', 'Session not found', 404);
    }

    const switchable: SessionState[] = [
      SessionState.Created,
      SessionState.KycPending,
      SessionState.KycApproved,
      SessionState.Onboarding,
      SessionState.ReadyForQuote,
      SessionState.QuotePending,
      SessionState.QuoteReceived,
    ];
    if (!switchable.includes(session.state)) {
      throw new SessionError(
        'account_switch_not_allowed',
        'Account can only be switched before funding',
        409,
      );
    }

    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);

    if (session.accountId === input.accountId) {
      return session;
    }

    await quotesRepo.expireOutstandingBySessionId(session.id);

    const nextSubStatus = { ...(session.subStatus ?? {}) };
    delete nextSubStatus.wallet;
    delete nextSubStatus.bank_link;
    delete nextSubStatus.named_account;

    const updated = await sessionsRepo.updateAccount(session.id, input.accountId, nextSubStatus);
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'session.account_switched',
      resourceType: 'session',
      resourceId: session.id,
      changes: {
        from_account_id: session.accountId,
        to_account_id: input.accountId,
        state: session.state,
      },
    });
    return updated;
  }
}

function buildSessionMetadata(
  metadata: Record<string, unknown> | undefined,
  settlement?: SettlementInput,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(metadata ?? {}) };
  if (settlement) {
    next.settlement = toStoredSettlement(parseSettlementConfig(settlement));
  }
  return next;
}

export class SessionError extends AppError {
  constructor(code: string, message: string, statusCode: number) {
    super(code, message, statusCode);
    this.name = 'SessionError';
  }
}

export const sessionService = new SessionService();
