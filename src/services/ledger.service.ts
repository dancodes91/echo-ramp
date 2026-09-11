import { ledgerRepo } from '../db/repositories/ledger.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { deriveLedgerDirection, type LedgerDirection } from '../domain/ledger-direction.js';
import { LedgerEvent, LedgerEventType } from '../types/index.js';

export type { LedgerDirection };
export type LedgerStatus = 'completed' | 'failed' | 'pending';

export interface AppendLedgerEventInput {
  sessionId?: string | null;
  eventType: LedgerEventType;
  asset: string;
  amount: string;
  amountBase?: bigint | null;
  amountDecimals?: number | null;
  counterparty: string;
  referenceId?: string;
  metadata?: Record<string, unknown>;
  userId?: string | null;
  integratorId?: string | null;
  accountId?: string | null;
  orderId?: string | null;
  transferId?: string | null;
  chainTransactionId?: string | null;
  walletActionId?: string | null;
  railOrderId?: string | null;
  direction?: LedgerDirection | null;
  txHash?: string | null;
  status?: LedgerStatus;
}

export class LedgerService {
  async appendEvent(input: AppendLedgerEventInput): Promise<LedgerEvent> {
    let userId = input.userId ?? null;
    let integratorId = input.integratorId ?? null;
    let accountId = input.accountId ?? null;

    if ((!userId || !integratorId || !accountId) && input.sessionId) {
      const session = await sessionsRepo.findById(input.sessionId);
      if (session) {
        userId = userId ?? session.userId;
        integratorId = integratorId ?? session.integratorId;
        accountId = accountId ?? session.accountId;
      }
    }

    return ledgerRepo.append({
      sessionId: input.sessionId ?? null,
      userId,
      integratorId,
      accountId,
      orderId: input.orderId ?? null,
      transferId: input.transferId ?? null,
      chainTransactionId: input.chainTransactionId ?? null,
      walletActionId: input.walletActionId ?? null,
      railOrderId: input.railOrderId ?? null,
      eventType: input.eventType,
      asset: input.asset,
      amount: input.amount,
      amountBase: input.amountBase ?? null,
      amountDecimals: input.amountDecimals ?? null,
      direction: input.direction ?? deriveLedgerDirection(input.eventType),
      counterparty: input.counterparty,
      referenceId: input.referenceId ?? null,
      txHash: input.txHash ?? null,
      status: input.status ?? 'completed',
      metadata: input.metadata ?? {},
    });
  }

  async getEventsForSession(sessionId: string): Promise<LedgerEvent[]> {
    return ledgerRepo.findBySessionId(sessionId);
  }
}

export const ledgerService = new LedgerService();
