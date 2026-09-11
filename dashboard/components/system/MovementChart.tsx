'use client';

import { Alert, Box, Typography } from '@mui/material';
import { LineChart } from '@mui/x-charts/LineChart';
import { useMemo } from 'react';

import type { PlatformActivityItem } from '@/lib/platformApi';
import { decimalToChartNumber } from '@/lib/forms/amount';

function signedAmount(item: PlatformActivityItem): number | null {
  if (!item.amount) {
    return null;
  }
  const value = decimalToChartNumber(item.amount);
  if (value == null) {
    return null;
  }
  if (item.direction === 'out') {
    return -value;
  }
  if (item.direction === 'in') {
    return value;
  }
  return 0;
}

export function MovementChart({ items }: { items: PlatformActivityItem[] }) {
  const series = useMemo(() => {
    const chronological = [...items]
      .filter((item) => item.amount)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    let running = 0;
    const points: { t: Date; v: number }[] = [];
    for (const item of chronological) {
      const delta = signedAmount(item);
      if (delta == null) {
        continue;
      }
      running += delta;
      points.push({ t: new Date(item.created_at), v: running });
    }
    return points;
  }, [items]);

  if (series.length < 2) {
    return (
      <Alert severity="info">
        Movement chart appears after two or more ledger amounts. Figures are display-only and are
        not used to settle.
      </Alert>
    );
  }

  return (
    <Box>
      <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mb: 1 }}>
        Approximate ledger movement · display only, not a balance
      </Typography>
      <LineChart
        height={220}
        xAxis={[{ data: series.map((point) => point.t), scaleType: 'time', label: 'Time' }]}
        series={[{ data: series.map((point) => point.v), label: 'Net movement', area: true }]}
        margin={{ left: 56, right: 16, top: 16, bottom: 32 }}
      />
    </Box>
  );
}
