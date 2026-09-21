'use client';

import { Button, Card, CardContent, Chip, Stack, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { type GridColDef } from '@mui/x-data-grid';
import { useMemo, useState } from 'react';

import { ActivityList } from '@/components/native/ActivityList';
import { PageHeader } from '@/components/native/PageHeader';
import { StatusDrawer } from '@/components/native/StatusDrawer';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { EchoDataGrid } from '@/components/system/EchoDataGrid';
import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import { QueryState } from '@/components/system/QueryState';
import { downloadActivityCsv } from '@/lib/activityCsv';
import type { PlatformActivityItem } from '@/lib/platformApi';
import { usePlatformActivity } from '@/lib/query/hooks';

type DirectionTab = 'all' | 'in' | 'out';
type KindFilter = 'all' | 'transfer' | 'order' | 'rail_order' | 'wallet_action' | 'bank_link' | 'wallet';

const KIND_LABELS: Record<KindFilter, string> = {
  all: 'All types',
  transfer: 'Transfer',
  order: 'Legacy ramp',
  rail_order: 'Corridor',
  wallet_action: 'Wallet',
  bank_link: 'Bank',
  wallet: 'Wallet added',
};

const columns: GridColDef<PlatformActivityItem>[] = [
  { field: 'created_at', headerName: 'When', flex: 1, minWidth: 160,
    valueFormatter: (value) => (typeof value === 'string' ? new Date(value).toLocaleString() : '') },
  { field: 'title', headerName: 'Title', flex: 1.4, minWidth: 180 },
  { field: 'kind', headerName: 'Type', width: 120, valueFormatter: (value) => String(value).replace(/_/g, ' ') },
  { field: 'direction', headerName: 'Dir', width: 80 },
  {
    field: 'amount',
    headerName: 'Amount',
    width: 160,
    align: 'right',
    headerAlign: 'right',
    cellClassName: 'echo-grid-money',
    valueGetter: (_value, row) =>
      row.amount ? `${row.direction === 'out' ? '−' : row.direction === 'in' ? '+' : ''}${row.amount} ${row.asset ?? ''}` : '',
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 140,
    renderCell: (params) => <LiveStatusChip status={params.value} />,
  },
];

export default function ActivityPage() {
  const { openAddMoney } = useNativeUi();
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down('md'));
  const [direction, setDirection] = useState<DirectionTab>('all');
  const [kind, setKind] = useState<KindFilter>('all');
  const [selected, setSelected] = useState<PlatformActivityItem | null>(null);
  const activityQuery = usePlatformActivity();
  const items = activityQuery.data?.items ?? [];

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (direction !== 'all' && item.direction !== direction) {
        return false;
      }
      if (kind !== 'all' && item.kind !== kind) {
        return false;
      }
      return true;
    });
  }, [items, direction, kind]);

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Activity"
        subtitle="Ledger for this account — transfers, ramps, banks, and wallets. In-flight rows refresh automatically."
        actions={
          <Stack direction="row" spacing={1}>
            <Button
              variant="outlined"
              onClick={() => downloadActivityCsv(filtered, 'echo-activity.csv')}
              disabled={filtered.length === 0}
            >
              Export CSV
            </Button>
            <Button variant="outlined" onClick={() => openAddMoney()}>
              Add money
            </Button>
          </Stack>
        }
      />

      <Card>
        <CardContent>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
            {(['all', 'in', 'out'] as DirectionTab[]).map((value) => (
              <Button
                key={value}
                size="small"
                variant={direction === value ? 'outlined' : 'text'}
                onClick={() => setDirection(value)}
              >
                {value === 'all' ? 'All' : value === 'in' ? 'In' : 'Out'}
              </Button>
            ))}
          </Stack>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
            {(Object.keys(KIND_LABELS) as KindFilter[]).map((value) => (
              <Chip
                key={value}
                size="small"
                label={KIND_LABELS[value]}
                color={kind === value ? 'primary' : 'default'}
                variant={kind === value ? 'filled' : 'outlined'}
                onClick={() => setKind(value)}
              />
            ))}
          </Stack>
          <QueryState
            isPending={activityQuery.isPending}
            isError={activityQuery.isError}
            error={activityQuery.error}
            onRetry={() => void activityQuery.refetch()}
            isEmpty={filtered.length === 0}
            emptyTitle="Nothing matches"
            emptyDescription="Try another filter, or add money / send to create activity."
            emptyAction={
              <Button variant="contained" onClick={() => openAddMoney()} sx={{ mt: 1 }}>
                Add money
              </Button>
            }
          >
            {compact ? (
              <ActivityList items={filtered} onSelect={setSelected} />
            ) : (
              <EchoDataGrid
                rows={filtered}
                columns={columns}
                onRowClick={(params) => setSelected(params.row)}
              />
            )}
          </QueryState>
        </CardContent>
      </Card>

      <StatusDrawer open={Boolean(selected)} onClose={() => setSelected(null)} item={selected} />
    </Stack>
  );
}
