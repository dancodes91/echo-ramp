/** Internal dispatcher keys → canonical integrator-facing event names. */
export const INTERNAL_TO_CANONICAL_EVENT: Record<string, string> = {
  created: 'session.created',
  quote_ready: 'quote.ready',
  quote_accepted: 'quote.accepted',
  compliance_pending: 'order.submitted',
  order_filled: 'order.filled',
  completed: 'order.completed',
  transfer_screening_passed: 'transfer.screening_passed',
  transfer_completed: 'transfer.completed',
  failed: 'order.failed',
  status_change: 'order.submitted',
  test: 'test',
};

export function toCanonicalEventType(internalEventType: string): string {
  return INTERNAL_TO_CANONICAL_EVENT[internalEventType] ?? internalEventType;
}

export function subscriptionMatchesEvent(subscriptionEvents: string[], canonicalEvent: string): boolean {
  if (subscriptionEvents.length === 0) {
    return true;
  }
  return subscriptionEvents.includes(canonicalEvent);
}
