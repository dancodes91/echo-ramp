import { encodeFunctionData, erc20Abi } from 'viem';

import { decimalToBaseUnits } from './amount.js';

export function encodeErc20Transfer(input: {
  tokenAddress: string;
  to: string;
  amount: string;
  decimals: number;
}): { to: `0x${string}`; data: `0x${string}` } {
  const units = decimalToBaseUnits(input.amount, input.decimals);
  return {
    to: input.tokenAddress as `0x${string}`,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [input.to as `0x${string}`, units],
    }),
  };
}
