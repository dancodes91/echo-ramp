'use client';

import { Box, Card, CardContent, Stack, Typography } from '@mui/material';
import { PieChart } from '@mui/x-charts/PieChart';
import { useMemo } from 'react';

import { TokenWithChainIcon } from '@/components/native/CryptoIcons';
import { displayAmount, displayAmountChartValue, isStablecoin } from '@/lib/holdings';
import type { PlatformTokenBalance } from '@/lib/platformApi';

const STABLE_COLORS: Record<string, string> = {
  USDC: '#5D57E0',
  USDT: '#8FA3E8',
};

export function HoldingsDonut({ holdings }: { holdings: PlatformTokenBalance[] }) {
  const { slices, others, total } = useMemo(() => {
    const pie: Array<{
      id: string;
      label: string;
      value: number;
      color: string;
      display: string;
    }> = [];
    const rest: PlatformTokenBalance[] = [];
    let sum = 0;
    for (const row of holdings) {
      const asset = row.asset.trim().toUpperCase();
      if (isStablecoin(asset)) {
        const value = displayAmountChartValue(row);
        if (value != null && value > 0) {
          pie.push({
            id: `${row.wallet_id}:${row.chain}:${asset}`,
            label: asset,
            value,
            color: STABLE_COLORS[asset] ?? '#5D57E0',
            display: displayAmount(row),
          });
          sum += value;
        }
      } else {
        rest.push(row);
      }
    }
    return { slices: pie, others: rest, total: sum };
  }, [holdings]);

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Typography sx={{ fontWeight: 700, fontSize: '1.05rem' }}>Wallet tokens</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.35, mb: 2 }}>
          Stablecoins at par · display only
        </Typography>
        {slices.length === 0 && others.length === 0 && holdings.length === 0 ? (
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Tokens appear here once observed on a linked wallet.
          </Typography>
        ) : (
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            alignItems="center"
          >
            <Box sx={{ position: 'relative', width: 168, height: 168, flexShrink: 0 }}>
              {slices.length > 0 ? (
                <PieChart
                  width={168}
                  height={168}
                  slotProps={{ legend: { hidden: true } }}
                  sx={{ '& .MuiChartsLegend-root': { display: 'none' } }}
                  series={[
                    {
                      data: slices.map((slice) => ({
                        id: slice.id,
                        value: slice.value,
                        label: slice.label,
                        color: slice.color,
                      })),
                      innerRadius: 52,
                      outerRadius: 76,
                      paddingAngle: 2,
                      cornerRadius: 3,
                    },
                  ]}
                  margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                />
              ) : (
                <Box
                  sx={{
                    width: 168,
                    height: 168,
                    borderRadius: '50%',
                    border: '16px solid',
                    borderColor: 'divider',
                  }}
                />
              )}
              <Box
                sx={{
                  position: 'absolute',
                  inset: 0,
                  display: 'grid',
                  placeItems: 'center',
                  pointerEvents: 'none',
                }}
              >
                <Typography sx={{ fontWeight: 700, fontSize: '1.25rem' }}>{holdings.length}</Typography>
              </Box>
            </Box>
            <Stack spacing={1.25} sx={{ flex: 1, minWidth: 0, width: '100%' }}>
              {slices.map((slice) => {
                const share = total > 0 ? Math.round((slice.value / total) * 1000) / 10 : 0;
                return (
                  <Stack
                    key={slice.id}
                    direction="row"
                    justifyContent="space-between"
                    spacing={1}
                    alignItems="center"
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                      <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: slice.color, flexShrink: 0 }} />
                      <Typography sx={{ fontWeight: 600, fontSize: '0.85rem' }}>{slice.label}</Typography>
                    </Stack>
                    <Typography
                      sx={{
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontVariantNumeric: 'tabular-nums',
                        fontSize: '0.8rem',
                        fontWeight: 650,
                      }}
                    >
                      {slice.display} · {share}%
                    </Typography>
                  </Stack>
                );
              })}
              {others.map((row) => (
                <Stack
                  key={`${row.wallet_id}:${row.chain}:${row.asset}`}
                  direction="row"
                  justifyContent="space-between"
                  spacing={1}
                  alignItems="center"
                >
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                    <TokenWithChainIcon asset={row.asset} chain={row.chain} size={18} chainSize={10} />
                    <Typography sx={{ fontWeight: 600, fontSize: '0.85rem' }}>{row.asset}</Typography>
                  </Stack>
                  <Typography
                    sx={{
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      fontVariantNumeric: 'tabular-nums',
                      fontSize: '0.8rem',
                      fontWeight: 650,
                    }}
                  >
                    {displayAmount(row)}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
