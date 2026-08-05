import { EchoSession, SessionDirection, SessionState } from '../types/index.js';
import { AppError } from '../errors/app.error.js';
import { signClientToken } from '../lib/jwt.js';
import { inferCorridor, initialSessionState, initialSubStatus, toClientSessionResponse, toCreateSessionResponse } from '../lib/session-response.js';
import { complianceRepo } from '../db/repositories/compliance.repo.js';
import { namedAccountsRepo } from '../db/repositories/named-accounts.repo.js';
import { ordersRepo } from '../db/repositories/orders.repo.js';
import { quotesRepo } from '../db/repositories/quotes.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { usersRepo } from '../db/repositories/users.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { TransitionReason } from '../domain/session-state-machine.js';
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

    const corridor = inferCorridor(input.amountCurrency ?? 'USD', input.corridor);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const state = initialSessionState(input.direction);
    const subStatus = initialSubStatus(input.direction);

    const session = await sessionsRepo.create({
      integratorId: input.integratorId,
      userId: user.id,
      direction: input.direction,
      sourceAsset: input.sourceAsset,
      targetAsset: input.targetAsset,
      amountNumeric: input.amountNumeric ?? null,
      amountCurrency: input.amountCurrency ?? null,
      state,
      subStatus,
      corridor,
      metadata: input.metadata ?? {},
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

    const [user, kycProfile, namedAccount, wallets, activeQuote, activeOrder] = await Promise.all([
      usersRepo.findById(userId),
      complianceRepo.findKycProfileByUserId(userId),
      namedAccountsRepo.findByUserId(userId),
      walletsRepo.findByUserId(userId),
      quotesRepo.findActiveBySessionId(sessionId),
      ordersRepo.findBySessionId(sessionId),
    ]);

    return toClientSessionResponse({
      session,
      clientToken,
      integratorUserId: user?.integratorUserId,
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

  async transitionState(
    sessionId: string,
    newState: SessionState,
    reason: TransitionReason = 'manual_admin',
  ): Promise<EchoSession> {
    return sessionStateMachine.transition(sessionId, newState, reason);
  }
}

export class SessionError extends AppError {
  constructor(code: string, message: string, statusCode: number) {
    super(code, message, statusCode);
    this.name = 'SessionError';
  }
}

export const sessionService = new SessionService();
