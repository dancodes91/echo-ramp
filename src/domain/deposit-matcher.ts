import {
  ComplianceCheckpointStatus,
  EchoOrder,
  EchoSession,
  OrderStatus,
  SessionDirection,
} from '../types/index.js';
import { formatMoney, moneyFromDecimalString } from './money.js';
import { MoneyError } from '../errors/money.error.js';

export interface DepositCandidate {
  session: EchoSession;
  order: EchoOrder;
}

export interface DepositInput {
  amount: string;
  currency: string;
}

/**
 * Canonical 2-decimal fiat string for deposit matching.
 *
 * Legacy BCB/Lydiam amounts arrive with inconsistent trailing zeros
 * (`"25000"` vs `"25000.00"`). Normalising through {@link Money} keeps the
 * comparison exact and never touches a float (rule 8). Unparseable input is
 * returned unchanged so a garbage deposit fails the string match instead of
 * being silently coerced.
 */
export function normalizeFiatAmount(amount: string): string {
  try {
    return formatMoney(moneyFromDecimalString(amount, 2, 'FIAT', 'half_up'));
  } catch (err) {
    if (err instanceof MoneyError) {
      return amount;
    }
    throw err;
  }
}

function amountsMatch(depositAmount: string, orderAmount: string): boolean {
  return normalizeFiatAmount(depositAmount) === normalizeFiatAmount(orderAmount);
}

function currencyMatches(
  depositCurrency: string,
  session: EchoSession,
): boolean {
  if (!session.amountCurrency) {
    return true;
  }
  return depositCurrency.toUpperCase() === session.amountCurrency.toUpperCase();
}

function isOffRampFillCandidate(order: EchoOrder): boolean {
  return (
    order.complianceStatus === ComplianceCheckpointStatus.Cleared &&
    order.txHash !== null &&
    (order.status === OrderStatus.Submitted || order.status === OrderStatus.CompliancePending)
  );
}

function isOnRampDepositCandidate(order: EchoOrder | undefined): boolean {
  if (!order) {
    return true;
  }
  return order.status === OrderStatus.PendingSubmission;
}

export function matchDepositToOrder(
  sessions: EchoSession[],
  ordersBySessionId: Map<string, EchoOrder>,
  deposit: DepositInput,
): DepositCandidate | null {
  const rampSessions = sessions.filter(
    (s) =>
      s.direction === SessionDirection.OffRamp || s.direction === SessionDirection.OnRamp,
  );

  const candidates: DepositCandidate[] = [];

  for (const session of rampSessions) {
    const order = ordersBySessionId.get(session.id);
    if (!order) {
      if (session.direction === SessionDirection.OnRamp) {
        continue;
      }
      continue;
    }

    if (!amountsMatch(deposit.amount, order.fiatAmount)) {
      continue;
    }

    if (!currencyMatches(deposit.currency, session)) {
      continue;
    }

    if (session.direction === SessionDirection.OffRamp && isOffRampFillCandidate(order)) {
      candidates.push({ session, order });
      continue;
    }

    if (session.direction === SessionDirection.OnRamp && isOnRampDepositCandidate(order)) {
      candidates.push({ session, order });
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.order.createdAt.getTime() - a.order.createdAt.getTime());
  return candidates[0] ?? null;
}

export function shouldSubmitOnRampOrder(candidate: DepositCandidate): boolean {
  return (
    candidate.session.direction === SessionDirection.OnRamp &&
    candidate.order.status === OrderStatus.PendingSubmission &&
    candidate.order.providerOrderId === null
  );
}

export function shouldFillOffRampOrder(candidate: DepositCandidate): boolean {
  return (
    candidate.session.direction === SessionDirection.OffRamp &&
    candidate.order.complianceStatus === ComplianceCheckpointStatus.Cleared &&
    candidate.order.txHash !== null &&
    (candidate.order.status === OrderStatus.Submitted ||
      candidate.order.status === OrderStatus.CompliancePending)
  );
}
