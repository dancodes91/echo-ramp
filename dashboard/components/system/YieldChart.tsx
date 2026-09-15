'use client';

import { Alert, Box, Typography } from '@mui/material';
import { BarChart } from '@mui/x-charts/BarChart';

import type { PlatformEarnVault } from '@/lib/platformApi';

export function YieldChart({ vaults }: { vaults: PlatformEarnVault[] }) {
  const rows = vaults.filter((vault) => vault.apy_bps != null);
  if (rows.length === 0) {
    return (
      <Alert severity="info">
        Vault APY is shown when the provider reports it. Rheza does not forecast yield.
      </Alert>
    );
  }

  return (
    <Box>
      <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mb: 1 }}>
        Reported vault APY · provider figure, not a forecast
      </Typography>
      <BarChart
        height={220}
        xAxis={[{ data: rows.map((row) => row.name || row.protocol), scaleType: 'band' }]}
        series={[
          {
            data: rows.map((row) => (row.apy_bps ?? 0) / 100),
            label: 'APY %',
          },
        ]}
        margin={{ left: 48, right: 16, top: 16, bottom: 48 }}
      />
    </Box>
  );
}
