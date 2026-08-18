'use client';

import { Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';

import { ActivityList } from '@/components/native/ActivityList';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { listPlatformActivity, type PlatformActivityItem } from '@/lib/platformApi';

type Tab = 'all' | 'in' | 'out';

export default function ActivityPage() {
  const { token, activeAccount } = usePlatform();
  const [tab, setTab] = useState<Tab>('all');
  const [items, setItems] = useState<PlatformActivityItem[]>([]);

  useEffect(() => {
    if (!token) {
      return;
    }
    void listPlatformActivity(token).then((result) => setItems(result.items));
  }, [token, activeAccount?.account_id]);

  const filtered = useMemo(() => {
    if (tab === 'all') {
      return items;
    }
    return items.filter((item) => item.direction === tab);
  }, [items, tab]);

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 2 }}>
          Activity
        </Typography>
        <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
          {(['all', 'in', 'out'] as Tab[]).map((value) => (
            <Button
              key={value}
              variant={tab === value ? 'outlined' : 'text'}
              onClick={() => setTab(value)}
            >
              {value === 'all' ? 'All' : value === 'in' ? 'In' : 'Out'}
            </Button>
          ))}
        </Stack>
        <ActivityList items={filtered} />
      </CardContent>
    </Card>
  );
}
