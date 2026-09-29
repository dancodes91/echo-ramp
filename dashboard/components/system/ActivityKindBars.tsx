'use client';

import { Box, Typography } from '@mui/material';
import { BarChart } from '@mui/x-charts/BarChart';
import { useMemo } from 'react';

import type { PlatformActivityItem } from '@/lib/platformApi';
import { portalActivityKind } from '@/lib/portal-language';

export function ActivityKindBars({ items }: { items: PlatformActivityItem[] }) {
  const rows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    }
    const grouped = new Map<string, number>();
    for (const [kind, count] of counts) {
      const label = portalActivityKind(kind);
      grouped.set(label, (grouped.get(label) ?? 0) + count);
    }
    return [...grouped.entries()].map(([label, count]) => ({ label, count }));
  }, [items]);

  if (rows.length === 0) {
    return null;
  }

  return (
    <Box sx={{ mb: 1 }}>
      <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mb: 0.5 }}>
        Count by type · not volume
      </Typography>
      <BarChart
        height={160}
        xAxis={[{ data: rows.map((row) => row.label), scaleType: 'band' }]}
        series={[{ data: rows.map((row) => row.count), label: 'Count', color: '#5D57E0' }]}
        margin={{ left: 36, right: 8, top: 8, bottom: 32 }}
      />
    </Box>
  );
}
