import { getAddress, isAddress } from 'viem';

import { ValidationError } from '../errors/validation.error.js';
import { CHAIN_BASE } from '../lib/chains.js';
import { isValidEvmAddress } from '../lib/evm-address.js';
import { MovementDirection } from '../types/index.js';

export const SETTLEMENT_CHAIN = CHAIN_BASE;

export type OnRampSettlementMode = 'straight_through' | 'privy_then_forward';

/** Off-ramp always sources from the user's Privy wallet. */
export type OffRampSettlementMode = 'privy_source';

/** No host destination: on-ramp credits Privy (today's default). */
export type UnsetSettlementMode = 'privy_wallet';

export type SettlementMode = OnRampSettlementMode | OffRampSettlementMode | UnsetSettlementMode;

export interface SettlementConfig {
  readonly onRampMode: OnRampSettlementMode;
  readonly destinationAddress: string;
  readonly destinationMemo: string | null;
  readonly locked: true;
  readonly chain: typeof SETTLEMENT_CHAIN;
}

export interface SettlementPublicView {
  readonly on_ramp_mode: OnRampSettlementMode | null;
  readonly destination_address: string | null;
  readonly destination_memo: string | null;
  readonly locked: true;
  readonly chain: typeof SETTLEMENT_CHAIN;
  readonly source: 'session' | 'account' | 'none';
}

export interface SettlementInput {
  on_ramp_mode?: OnRampSettlementMode;
  destination_address: string;
  destination_memo?: string | null;
}

export interface MovementAddressResolution {
  readonly destinationAddress: string;
  readonly refundAddress: string;
  readonly settlementMode: SettlementMode;
  readonly settlementAddress: string | null;
}

const MEMO_MAX = 128;

export function checksumSettlementAddress(address: string): string {
  const trimmed = address.trim();
  if (!isValidEvmAddress(trimmed)) {
    throw new ValidationError('Settlement destination must be a 20-byte EVM address', {
      field: 'destination_address',
    });
  }
  if (!isAddress(trimmed, { strict: true })) {
    throw new ValidationError('Settlement destination failed EIP-55 checksum validation', {
      field: 'destination_address',
    });
  }
  return getAddress(trimmed);
}

export function parseSettlementConfig(input: SettlementInput): SettlementConfig {
  const destinationAddress = checksumSettlementAddress(input.destination_address);
  const memo = normalizeMemo(input.destination_memo);
  return {
    onRampMode: input.on_ramp_mode ?? 'straight_through',
    destinationAddress,
    destinationMemo: memo,
    locked: true,
    chain: SETTLEMENT_CHAIN,
  };
}

export function readStoredSettlement(value: unknown): SettlementConfig | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const row = value as Record<string, unknown>;
  const address =
    typeof row.destination_address === 'string'
      ? row.destination_address
      : typeof row.destinationAddress === 'string'
        ? row.destinationAddress
        : null;
  if (!address) {
    return null;
  }
  const modeRaw = row.on_ramp_mode ?? row.onRampMode;
  const mode: OnRampSettlementMode =
    modeRaw === 'privy_then_forward' ? 'privy_then_forward' : 'straight_through';
  try {
    return parseSettlementConfig({
      on_ramp_mode: mode,
      destination_address: address,
      destination_memo:
        typeof row.destination_memo === 'string'
          ? row.destination_memo
          : typeof row.destinationMemo === 'string'
            ? row.destinationMemo
            : null,
    });
  } catch {
    return null;
  }
}

export function toStoredSettlement(config: SettlementConfig): Record<string, unknown> {
  return {
    on_ramp_mode: config.onRampMode,
    destination_address: config.destinationAddress,
    destination_memo: config.destinationMemo,
    locked: true,
    chain: config.chain,
  };
}

export function toPublicSettlementView(
  config: SettlementConfig | null,
  source: SettlementPublicView['source'],
): SettlementPublicView {
  if (!config) {
    return {
      on_ramp_mode: null,
      destination_address: null,
      destination_memo: null,
      locked: true,
      chain: SETTLEMENT_CHAIN,
      source: 'none',
    };
  }
  return {
    on_ramp_mode: config.onRampMode,
    destination_address: config.destinationAddress,
    destination_memo: config.destinationMemo,
    locked: true,
    chain: config.chain,
    source,
  };
}

export function settlementEquals(left: SettlementConfig, right: SettlementConfig): boolean {
  return (
    left.onRampMode === right.onRampMode &&
    left.destinationAddress === right.destinationAddress &&
    (left.destinationMemo ?? null) === (right.destinationMemo ?? null)
  );
}

export function truncateAddress(address: string): string {
  if (address.length < 12) {
    return address;
  }
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function toEventSettlementDetail(config: SettlementConfig | null): Record<string, unknown> | undefined {
  if (!config) {
    return undefined;
  }
  return {
    on_ramp_mode: config.onRampMode,
    destination_address: truncateAddress(config.destinationAddress),
    locked: true,
    chain: config.chain,
  };
}

export function resolveMovementAddresses(input: {
  direction: MovementDirection;
  privyAddress: string;
  settlement: SettlementConfig | null;
}): MovementAddressResolution {
  const privyAddress = checksumSettlementAddress(input.privyAddress);

  if (input.direction === MovementDirection.CryptoToFiat) {
    return {
      destinationAddress: privyAddress,
      refundAddress: privyAddress,
      settlementMode: 'privy_source',
      settlementAddress: null,
    };
  }

  if (!input.settlement) {
    return {
      destinationAddress: privyAddress,
      refundAddress: privyAddress,
      settlementMode: 'privy_wallet',
      settlementAddress: null,
    };
  }

  if (input.settlement.onRampMode === 'straight_through') {
    return {
      destinationAddress: input.settlement.destinationAddress,
      refundAddress: privyAddress,
      settlementMode: 'straight_through',
      settlementAddress: input.settlement.destinationAddress,
    };
  }

  return {
    destinationAddress: privyAddress,
    refundAddress: privyAddress,
    settlementMode: 'privy_then_forward',
    settlementAddress: input.settlement.destinationAddress,
  };
}

function normalizeMemo(value: string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > MEMO_MAX) {
    throw new ValidationError(`Settlement memo must be at most ${MEMO_MAX} characters`, {
      field: 'destination_memo',
    });
  }
  return trimmed;
}
