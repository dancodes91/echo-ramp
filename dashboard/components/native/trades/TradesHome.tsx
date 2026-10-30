'use client';

import { Alert, Button, Stack } from '@mui/material';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { PageHeader } from '@/components/native/PageHeader';
import { PageSkeleton } from '@/components/system/QueryState';
import { useTradeStore } from '@/lib/trades/use-trades';

import { StartTradeDialog } from './StartTradeDialog';
import { TradeList } from './TradeList';

export function TradesHome() {
  const store = useTradeStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  if (store.trades == null) {
    return store.error ? <Alert severity="error">{store.error}</Alert> : <PageSkeleton />;
  }

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Trades"
        subtitle="Each trade keeps its terms, recorded payments, milestones, documents, and thread."
        actions={
          <Button variant="contained" onClick={() => setOpen(true)}>
            Start a trade
          </Button>
        }
      />
      {store.error ? (
        <Alert severity="error" onClose={store.clearError}>
          {store.error}
        </Alert>
      ) : null}
      <TradeList
        trades={store.trades}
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
