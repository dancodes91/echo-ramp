export const FUNDING_DIRECTIONS = ['on_ramp', 'off_ramp'] as const;
export const FUNDING_METHODS = ['stripe_card', 'bridge_bank'] as const;
export const FUNDING_STATUSES = ['started', 'submitted', 'confirmed', 'requested'] as const;

export type WalletFundingDirection = (typeof FUNDING_DIRECTIONS)[number];
export type WalletFundingMethod = (typeof FUNDING_METHODS)[number];
export type WalletFundingStatus = (typeof FUNDING_STATUSES)[number];

export function isFundingMethodAllowed(
  direction: WalletFundingDirection,
  method: WalletFundingMethod,
): boolean {
  if (direction === 'off_ramp') {
    return method === 'bridge_bank';
  }
  return method === 'stripe_card' || method === 'bridge_bank';
}

export function auditActionForFunding(direction: WalletFundingDirection): string {
  return direction === 'off_ramp' ? 'wallet.cashout_requested' : 'wallet.funding_submitted';
}

export function defaultFundingStatus(
  direction: WalletFundingDirection,
  status?: WalletFundingStatus,
): WalletFundingStatus {
  if (status) {
    return status;
  }
  return direction === 'off_ramp' ? 'requested' : 'submitted';
}
