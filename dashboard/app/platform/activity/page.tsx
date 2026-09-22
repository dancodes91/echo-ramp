'use client';

import SearchIcon from '@mui/icons-material/Search';
import {
  Button,
  Card,
  CardContent,
  InputAdornment,
  Stack,
  Tab,
  Tabs,
  TextField,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { type GridColDef } from '@mui/x-data-grid';
import { useMemo, useState } from 'react';

import { ActivityList } from '@/components/native/ActivityList';
import { FilterChips } from '@/components/native/FilterChips';
import { PageHeader } from '@/components/native/PageHeader';
import { StatusDrawer } from '@/components/native/StatusDrawer';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { ActivityKindBars } from '@/components/system/ActivityKindBars';
import { EchoDataGrid } from '@/components/system/EchoDataGrid';
import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import { QueryState } from '@/components/system/QueryState';
import { downloadActivityCsv } from '@/lib/activityCsv';
import type { PlatformActivityItem } from '@/lib/platformApi';
import { usePlatformActivity } from '@/lib/query/hooks';

type DirectionTab = 'all' | 'in' | 'out';
type KindChip = 'all' | 'transfer' | 'corridor' | 'wallet' | 'bank';

const KIND_OPTIONS: Array<{ id: KindChip; label: string }> = [
  { id: 'all', label: 'All types' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'corridor', label: 'Corridor' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'bank', label: 'Bank' },
];

function matchesKind(item: PlatformActivityItem, kind: KindChip): boolean {
  if (kind === 'all') {
    return true;
  }
  if (kind === 'transfer') {
    return item.kind === 'transfer';
  }
  if (kind === 'corridor') {
    return item.kind === 'rail_order' || item.kind === 'order';
  }
  if (kind === 'wallet') {
    return item.kind === 'wallet' || item.kind === 'wallet_action';
  }
  return item.kind === 'bank_link';
}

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
  const [kind, setKind] = useState<KindChip>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<PlatformActivityItem | null>(null);
  const activityQuery = usePlatformActivity();
  const items = activityQuery.data?.items ?? [];

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (direction !== 'all' && item.direction !== direction) {
        return false;
      }
      if (!matchesKind(item, kind)) {
        return false;
      }
      if (!needle) {
        return true;
      }
      const haystack = [item.title, item.kind, item.reference, item.counterparty_label, item.status]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [items, direction, kind, query]);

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
            <Button variant="contained" onClick={() => openAddMoney()}>
              Add money
            </Button>
          </Stack>
        }
      />

      <Card>
        <CardContent>
          <Stack spacing={2.5} sx={{ mb: 2.5 }}>
            <Tabs
              value={direction}
              onChange={(_, value: DirectionTab) => setDirection(value)}
              variant="scrollable"
              allowScrollButtonsMobile
              sx={{
                minHeight: 44,
                borderBottom: '1px solid',
                borderColor: 'divider',
              }}
            >
              <Tab value="all" label="All" />
              <Tab value="in" label="Incoming" />
              <Tab value="out" label="Outgoing" />
            </Tabs>
            <FilterChips value={kind} options={KIND_OPTIONS} onChange={setKind} />
            <TextField
              label="Search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Title, reference, counterparty"
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
            />
          </Stack>
          <ActivityKindBars items={items} />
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
