import type { SettlementDestination } from '../api/rails-types.js';

export const BASE_USDC_ADDRESS = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const BASE_USDC_DECIMALS = 6;
export const SETTLEMENT_CHAIN = 'eip155:8453';

export function truncateAddress(address: string): string {
  if (address.length < 12) {
    return address;
  }
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function settlementEventDetail(
  settlement: SettlementDestination | null,
): Record<string, unknown> | undefined {
  if (!settlement?.destination_address) {
    return undefined;
  }
  return {
    on_ramp_mode: settlement.on_ramp_mode,
    destination_address: truncateAddress(settlement.destination_address),
    locked: true,
    chain: settlement.chain,
  };
}
