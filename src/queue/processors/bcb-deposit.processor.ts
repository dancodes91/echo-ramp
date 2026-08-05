import {
  matchDepositToOrder,
  shouldFillOffRampOrder,
  shouldSubmitOnRampOrder,
} from '../../domain/deposit-matcher.js';
import { namedAccountsRepo } from '../../db/repositories/named-accounts.repo.js';
import { ordersRepo } from '../../db/repositories/orders.repo.js';
import { sessionsRepo } from '../../db/repositories/sessions.repo.js';
import { ledgerService } from '../../services/ledger.service.js';
import { sessionStateMachine } from '../../services/session-state-machine.service.js';
import { webhookDispatcherService } from '../../services/webhook-dispatcher.service.js';
import { processOnRampFiatDeposit } from './on-ramp-deposit.processor.js';
import {
  LedgerEventType,
  OrderStatus,
  SessionState,
  type EchoOrder,
} from '../../types/index.js';

export interface BcbDepositPayload {
  iban: string;
  amount: string;
  currency: string;
  correlationId?: string;
  transactionId: string;
}

// Inbox bookkeeping (claim/processed) is handled by the caller.
export async function processBcbDeposit(deposit: BcbDepositPayload): Promise<void> {
  const namedAccount = await namedAccountsRepo.findByAccountIdentifier(deposit.iban);
  if (!namedAccount) {
    return;
  }

  const sessions = await sessionsRepo.findActiveByUserId(namedAccount.userId);
  const ordersBySessionId = new Map<string, EchoOrder>();

  for (const session of sessions) {
    const order = await ordersRepo.findBySessionId(session.id);
    if (order) {
      ordersBySessionId.set(session.id, order);
    }
  }

  const match = matchDepositToOrder(sessions, ordersBySessionId, deposit);

  if (!match) {
    return;
  }

  await ledgerService.appendEvent({
    sessionId: match.session.id,
    eventType: LedgerEventType.FiatDeposit,
    asset: deposit.currency,
    amount: deposit.amount,
    counterparty: 'bcb',
    referenceId: deposit.transactionId,
    orderId: match.order.id,
    metadata: { iban: deposit.iban, correlationId: deposit.correlationId },
  });

  if (shouldSubmitOnRampOrder(match)) {
    await processOnRampFiatDeposit(match, deposit);
  }

  if (shouldFillOffRampOrder(match)) {
    await ordersRepo.updateStatus(match.order.id, OrderStatus.Filled);
    await sessionStateMachine.transition(
      match.session.id,
      SessionState.Settling,
      'fiat_deposit_matched',
      { transaction_id: deposit.transactionId },
    );

    // Conversion record: crypto sent by the user has been converted and the
    // fiat proceeds have landed on the named account.
    await ledgerService.appendEvent({
      sessionId: match.session.id,
      eventType: LedgerEventType.OffRamp,
      asset: deposit.currency,
      amount: deposit.amount,
      counterparty: 'lydiam',
      referenceId: match.order.txHash ?? deposit.transactionId,
      orderId: match.order.id,
      txHash: match.order.txHash,
      metadata: {
        order_id: match.order.id,
        transaction_id: deposit.transactionId,
        tx_hash: match.order.txHash,
      },
    });

    await webhookDispatcherService.dispatch(match.session.integratorId, {
      eventType: 'order_filled',
      sessionId: match.session.id,
      data: {
        order_id: match.order.id,
        fiat_amount: deposit.amount,
        tx_hash: match.order.txHash,
      },
      timestamp: new Date(),
    });
  }
}
