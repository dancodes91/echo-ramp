'use client';

import { Alert, Button, Stack, Typography } from '@mui/material';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { PageHeader } from '@/components/native/PageHeader';
import { PageSkeleton } from '@/components/system/QueryState';
import { useTradeStore } from '@/lib/trades/use-trades';

import { ServerTradeList } from './ServerTradeList';
import { StartTradeDialog } from './StartTradeDialog';
import { TradeList } from './TradeList';
import { WorkspacePanel } from './WorkspacePanel';

export function TradesHome() {
  const store = useTradeStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  if (store.trades == null) {
    return store.error ? <Alert severity="error">{store.error}</Alert> : <PageSkeleton />;
  }
  const trades = store.trades;

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Trades"
        subtitle="Shared trades are stored for the signed-in businesses. Sample walkthroughs stay in this browser and are never funded."
      />
      {store.error ? (
        <Alert severity="error" onClose={store.clearError}>
          {store.error}
        </Alert>
      ) : null}
      <Stack spacing={1.5}>
        <Typography sx={{ fontWeight: 700 }}>Shared trades</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          Stored by Rheza and visible to both businesses on the trade.
        </Typography>
        <ServerTradeList />
      </Stack>
      <WorkspacePanel />
      <Stack spacing={1.5}>
        <Typography sx={{ fontWeight: 700 }}>Sample walkthroughs</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          These samples stay in this browser so you can try the flow. They are not shared trades and nothing in them is funded.
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button
            variant="outlined"
            onClick={() => {
              void store.openSample().then((id) => {
                if (id) {
                  router.push(`/platform/trades/${id}`);
                }
              });
            }}
          >
            View demo trade
          </Button>
          <Button variant="outlined" onClick={() => setOpen(true)}>
            Create demo trade
          </Button>
        </Stack>
      </Stack>
      <TradeList
        trades={trades}
        onStart={() => setOpen(true)}
        onOpenSample={() => {
          void store.openSample();
        }}
      />
      <StartTradeDialog
        open={open}
        onClose={() => setOpen(false)}
        onStart={(input) => {
          const id = store.startTrade(input);
          if (id) {
            router.push(`/platform/trades/${id}`);
          }
          return id;
        }}
      />
    </Stack>
  );
}
