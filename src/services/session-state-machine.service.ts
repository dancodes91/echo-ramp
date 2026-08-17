import {
  assertCanTransition,
  mergeSubStatus,
  TransitionContext,
  TransitionOptions,
  TransitionReason,
} from '../domain/session-state-machine.js';
import { sessionContextRepo } from '../db/repositories/session-context.repo.js';
import { ordersRepo } from '../db/repositories/orders.repo.js';
import { paymentAuthorisationsRepo } from '../db/repositories/payment-authorisations.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { SessionStateError } from '../errors/session-state.error.js';
import { config } from '../config/index.js';
import { auditService } from './audit.service.js';
import { ledgerService } from './ledger.service.js';
import { isPaymentAuthCompleted } from '../domain/payment-auth-gate.js';
import { EchoSession, LedgerEventType, SessionState, SessionSubStatus } from '../types/index.js';

export class SessionStateMachineService {
  async loadContext(sessionId: string): Promise<TransitionContext> {
    const session = await sessionsRepo.findById(sessionId);
    if (!session) {
      throw new SessionStateError('session_not_found', `Session not found: ${sessionId}`, 404);
    }

    const flags = await sessionContextRepo.loadUserFlags(session.userId, session.accountId);
    const order = await ordersRepo.findBySessionId(sessionId);
    const paymentAuth = order ? await paymentAuthorisationsRepo.findByOrderId(order.id) : null;

    return {
      session,
      ...flags,
      paymentAuthCompleted: isPaymentAuthCompleted(paymentAuth),
      activeOrderId: order?.id,
    };
  }

  async transition(
    sessionId: string,
    to: SessionState,
    reason: TransitionReason,
    metadataOrOptions?: Record<string, unknown> | (TransitionOptions & { metadata?: Record<string, unknown> }),
  ): Promise<EchoSession> {
    const opts: TransitionOptions & { metadata?: Record<string, unknown> } =
      metadataOrOptions &&
      ('subStatus' in metadataOrOptions ||
        'mergeSubStatus' in metadataOrOptions ||
        'metadata' in metadataOrOptions ||
        'relaxStateGuards' in metadataOrOptions)
        ? (metadataOrOptions as TransitionOptions & { metadata?: Record<string, unknown> })
        : { metadata: metadataOrOptions as Record<string, unknown> | undefined };

    const ctx = await this.loadContext(sessionId);
    const from = ctx.session.state;
    const nextSubStatus = mergeSubStatus(
      ctx.session.subStatus,
      opts.subStatus,
      opts.mergeSubStatus ?? true,
    );

    const sameState = from === to;
    const subStatusChanged =
      JSON.stringify(ctx.session.subStatus) !== JSON.stringify(nextSubStatus);

    if (sameState && !subStatusChanged) {
      return ctx.session;
    }

    assertCanTransition(from, to, ctx, {
      relaxStateGuards: opts.relaxStateGuards ?? config.RELAX_STATE_GUARDS,
      reason,
      subStatus: opts.subStatus,
      mergeSubStatus: opts.mergeSubStatus ?? true,
    });

    const updated = await sessionsRepo.updateState(sessionId, to, nextSubStatus);

    await ledgerService.appendEvent({
      sessionId,
      eventType: LedgerEventType.StateChange,
      asset: 'SESSION',
      amount: '0',
      counterparty: 'echo',
      referenceId: undefined,
      metadata: {
        from,
        to,
        reason,
        sub_status: nextSubStatus,
        ...(opts.metadata ?? {}),
      },
    });

    if (!sameState) {
      await auditService.record({
        actorType: 'system',
        action: 'session.state_changed',
        resourceType: 'session',
        resourceId: sessionId,
        changes: {
          from,
          to,
          reason,
          sub_status: nextSubStatus,
        },
      });
    }

    return updated;
  }

  async transitionEligibleSessionsForUser(
    userId: string,
    to: SessionState,
    reason: TransitionReason,
    filter?: (session: EchoSession) => boolean,
    subStatus?: SessionSubStatus,
  ): Promise<void> {
    const sessions = await sessionsRepo.findActiveByUserId(userId);
    const eligible = filter ? sessions.filter(filter) : sessions;

    for (const session of eligible) {
      try {
        await this.transition(session.id, to, reason, { subStatus, mergeSubStatus: true });
      } catch (err) {
        if (err instanceof SessionStateError && err.code === 'invalid_transition') {
          continue;
        }
        throw err;
      }
    }
  }
}

export const sessionStateMachine = new SessionStateMachineService();
