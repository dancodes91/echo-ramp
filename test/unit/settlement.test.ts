import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';

import { MovementDirection } from '../../src/types/index.js';
import {
  checksumSettlementAddress,
  parseSettlementConfig,
  readStoredSettlement,
  resolveMovementAddresses,
  truncateAddress,
} from '../../src/domain/settlement.js';

const PRIVY = '0x1111111111111111111111111111111111111111';
const HOST = '0x2222222222222222222222222222222222222222';

describe('settlement destination', () => {
  it('checksums a lowercase host address', () => {
    expect(checksumSettlementAddress(HOST.toLowerCase())).toBe(getAddress(HOST));
  });

  it('rejects a mixed-case address with a bad EIP-55 checksum', () => {
    expect(() =>
      checksumSettlementAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAED'),
    ).toThrow(/checksum/i);
  });

  it('requires a 20-byte EVM address', () => {
    expect(() => checksumSettlementAddress('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh')).toThrow(
      /EVM address/,
    );
  });

  it('sends on-ramp USDC straight to the host address and refunds to Privy', () => {
    const settlement = parseSettlementConfig({
      on_ramp_mode: 'straight_through',
      destination_address: HOST,
    });
    expect(
      resolveMovementAddresses({
        direction: MovementDirection.FiatToCrypto,
        privyAddress: PRIVY,
        settlement,
      }),
    ).toEqual({
      destinationAddress: getAddress(HOST),
      refundAddress: getAddress(PRIVY),
      settlementMode: 'straight_through',
      settlementAddress: getAddress(HOST),
    });
  });

  it('keeps on-ramp on Privy when mode is privy_then_forward', () => {
    const settlement = parseSettlementConfig({
      on_ramp_mode: 'privy_then_forward',
      destination_address: HOST,
    });
    expect(
      resolveMovementAddresses({
        direction: MovementDirection.FiatToCrypto,
        privyAddress: PRIVY,
        settlement,
      }),
    ).toEqual({
      destinationAddress: getAddress(PRIVY),
      refundAddress: getAddress(PRIVY),
      settlementMode: 'privy_then_forward',
      settlementAddress: getAddress(HOST),
    });
  });

  it('falls back to Privy when no settlement is stored', () => {
    expect(
      resolveMovementAddresses({
        direction: MovementDirection.FiatToCrypto,
        privyAddress: PRIVY,
        settlement: null,
      }).settlementMode,
    ).toBe('privy_wallet');
  });

  it('keeps off-ramp source and refund on Privy', () => {
    const settlement = parseSettlementConfig({
      on_ramp_mode: 'straight_through',
      destination_address: HOST,
    });
    expect(
      resolveMovementAddresses({
        direction: MovementDirection.CryptoToFiat,
        privyAddress: PRIVY,
        settlement,
      }),
    ).toEqual({
      destinationAddress: getAddress(PRIVY),
      refundAddress: getAddress(PRIVY),
      settlementMode: 'privy_source',
      settlementAddress: null,
    });
  });

  it('reads stored session metadata and truncates for events', () => {
    const stored = readStoredSettlement({
      on_ramp_mode: 'straight_through',
      destination_address: HOST,
      destination_memo: 'tag-1',
    });
    expect(stored?.destinationMemo).toBe('tag-1');
    expect(truncateAddress(getAddress(HOST))).toMatch(/^0x2222…2222$/);
  });
});
