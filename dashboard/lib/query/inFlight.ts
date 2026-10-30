const IN_FLIGHT = new Set([
  'pending',
  'initiated',
  'submitted',
  'created',
  'started',
  'requested',
  'screening_passed',
  'converting',
  'settling',
  'partially_filled',
  'partially_confirmed',
  'open',
  'unknown',
  'pending_acceptance',
  'locked',
  'fulfillment_pending',
  'cancellation_pending',
]);

const TERMINAL = new Set([
  'confirmed',
  'completed',
  'settled',
  'failed',
  'rejected',
  'cancelled',
  'canceled',
  'expired',
  'linked',
  'approved',
  'active',
]);

export const LIVE_STATUS_INTERVAL_MS = 4_000;

export function isInFlightStatus(status: string): boolean {
  return IN_FLIGHT.has(status.trim().toLowerCase());
}

export function isTerminalStatus(status: string): boolean {
  return TERMINAL.has(status.trim().toLowerCase());
}

export function livePollInterval(statuses: readonly string[]): number | false {
  return statuses.some(isInFlightStatus) ? LIVE_STATUS_INTERVAL_MS : false;
}
