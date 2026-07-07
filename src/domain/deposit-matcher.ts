import {
  ComplianceCheckpointStatus,
  EchoOrder,
  EchoSession,
  OrderStatus,
  SessionDirection,
} from '../types/index.js';

export interface DepositCandidate {
  session: EchoSession;
  order: EchoOrder;
}

export interface DepositInput {
  amount: string;
  currency: string;
}

export function normalizeFiatAmount(amount: string): string {
  const parsed = Number(amount);
  if (Number.isNaN(parsed)) {
    return amount;
  }
  return parsed.toFixed(2);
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
