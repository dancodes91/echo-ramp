'use client';

import { Box, Card, CardContent, Stack, Typography } from '@mui/material';
import { PieChart } from '@mui/x-charts/PieChart';

export interface AccountMixSlice {
  id: string;
  label: string;
  value: number;
  display: string;
  color: string;
}

export function AccountMixDonut({ slices }: { slices: AccountMixSlice[] }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Typography sx={{ fontWeight: 700, fontSize: '1.05rem' }}>Where the money sits</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.35, mb: 2 }}>
          Available, in progress, and a named account when one is open
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="center">
          <Box sx={{ position: 'relative', width: 168, height: 168, flexShrink: 0 }}>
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
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                display: 'grid',
                placeItems: 'center',
                pointerEvents: 'none',
              }}
            >
              <Typography sx={{ fontWeight: 700, fontSize: '1.25rem' }}>{slices.length}</Typography>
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
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}
