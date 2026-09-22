import { chainNetworkLabel } from '@/lib/explorer';
import { decimalToChartNumber, formatBaseUnits } from '@/lib/forms/amount';
import type { PlatformTokenBalance } from '@/lib/platformApi';

export function isStablecoin(asset: string): boolean {
  const key = asset.trim().toUpperCase();
  return key === 'USDC' || key === 'USDT';
}

export function firstUsdc(balances: PlatformTokenBalance[]): PlatformTokenBalance | undefined {
  return balances.find((row) => row.asset.trim().toUpperCase() === 'USDC');
}

export function displayAmount(row: PlatformTokenBalance): string {
  return formatBaseUnits(row.amount, row.decimals);
}

/** Chart-only. Never feed back into quotes or balances. */
export function displayAmountChartValue(row: PlatformTokenBalance): number | null {
  return decimalToChartNumber(displayAmount(row).replace(/,/g, ''));
}

export function chainCounts(
  balances: PlatformTokenBalance[],
): Array<{ chain: string; label: string; count: number }> {
  const map = new Map<string, number>();
  for (const row of balances) {
    map.set(row.chain, (map.get(row.chain) ?? 0) + 1);
  }
  return [...map.entries()].map(([chain, count]) => ({
    chain,
    count,
    label: chainNetworkLabel(chain),
  }));
}

export function filterHoldingsByChain(
  balances: PlatformTokenBalance[],
  chain: string | 'all',
): PlatformTokenBalance[] {
  if (chain === 'all') {
    return balances;
  }
  return balances.filter((row) => row.chain === chain);
}
