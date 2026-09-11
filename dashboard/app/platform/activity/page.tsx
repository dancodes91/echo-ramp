'use client';

import { Button, Card, CardContent, Chip, Stack } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';

import { ActivityList } from '@/components/native/ActivityList';
import { PageHeader } from '@/components/native/PageHeader';
import { StatusDrawer } from '@/components/native/StatusDrawer';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { listPlatformActivity, type PlatformActivityItem } from '@/lib/platformApi';

type DirectionTab = 'all' | 'in' | 'out';
type KindFilter = 'all' | 'transfer' | 'order' | 'rail_order' | 'bank_link' | 'wallet';

const KIND_LABELS: Record<KindFilter, string> = {
  all: 'All types',
  transfer: 'Transfer',
  order: 'Legacy ramp',
  rail_order: 'Corridor',
  bank_link: 'Bank',
  wallet: 'Wallet',
};

export default function ActivityPage() {
  const { token, activeAccount } = usePlatform();
  const { openAddMoney } = useNativeUi();
  const [direction, setDirection] = useState<DirectionTab>('all');
  const [kind, setKind] = useState<KindFilter>('all');
  const [items, setItems] = useState<PlatformActivityItem[]>([]);
  const [selected, setSelected] = useState<PlatformActivityItem | null>(null);

  useEffect(() => {
    if (!token) {
      return;
    }
    void listPlatformActivity(token).then((result) => setItems(result.items));
  }, [token, activeAccount?.account_id]);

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
        subtitle="Ledger for this account — transfers, ramps, banks, and wallets"
        actions={
          <Button variant="outlined" onClick={() => openAddMoney()}>
            Add money
          </Button>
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
          <ActivityList
            items={filtered}
            emptyTitle="Nothing matches"
            emptyDescription="Try another filter, or add money / send to create activity."
            emptyAction={
              <Button variant="contained" onClick={() => openAddMoney()} sx={{ mt: 1 }}>
                Add money
              </Button>
            }
            onSelect={setSelected}
          />
        </CardContent>
      </Card>

      <StatusDrawer open={Boolean(selected)} onClose={() => setSelected(null)} item={selected} />
    </Stack>
  );
}
