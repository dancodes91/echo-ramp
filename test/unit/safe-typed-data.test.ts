import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { hashTypedData, isAddress } from 'viem';
import { describe, expect, it } from 'vitest';

import { SAFE_VERSION, safeCallData } from '../../src/domain/safe-escrow.js';
import { SafeProtocolAdapter } from '../../src/adapters/safe/safe-protocol.adapter.js';

describe('Safe typed data', () => {
  it('binds a signature to the Safe transaction hash', async () => {
    const kit = await import('@safe-global/protocol-kit');
    const safeAddress = '0x1111111111111111111111111111111111111111';
    const safeTx = safeCallData({
      to: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
      data: '0xa9059cbb000000000000000000000000222222222222222222222222222222222222222200000000000000000000000000000000000000000000000000000000000186a0',
      nonce: 3,
    });
    const adapter = new SafeProtocolAdapter();
    const prepared = await adapter.prepare({
      chain: 'eip155:11155111',
      safeAddress,
      safeTx,
    });
    const kitHash = kit.calculateSafeTransactionHash(
      safeAddress,
      {
        ...safeTx,
        operation: 0,
      },
      SAFE_VERSION,
      11155111n,
    );
    const viemHash = hashTypedData({
      domain: prepared.typedData.domain,
      types: prepared.typedData.types,
      primaryType: prepared.typedData.primaryType,
      message: prepared.typedData.message,
    });
    expect(prepared.safeTxHash).toBe(kitHash);
    expect(viemHash).toBe(kitHash);

    const owner = privateKeyToAccount(generatePrivateKey());
    const signature = await owner.signTypedData({
      domain: prepared.typedData.domain,
      types: prepared.typedData.types,
      primaryType: prepared.typedData.primaryType,
      message: prepared.typedData.message,
    });
    const recovered = await adapter.recoverSigner(prepared, signature);
    expect(isAddress(recovered)).toBe(true);
    expect(recovered).toBe(owner.address);
    expect(prepared.typedData.domain.chainId).toBe(11155111);
  });
});
