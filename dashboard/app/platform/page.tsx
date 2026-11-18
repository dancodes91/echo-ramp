'use client';

import { Alert, Button, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { PageHeader } from '@/components/native/PageHeader';
import { ServerTradeList } from '@/components/native/trades/ServerTradeList';
import { TradeList } from '@/components/native/trades/TradeList';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { PageSkeleton } from '@/components/system/QueryState';
import { projectTradeView } from '@/lib/trades/model';
import { tradePathway } from '@/lib/trades/pathway';
import { useTradeStore } from '@/lib/trades/use-trades';

export default function PlatformHomePage() {
  const { activeAccount } = usePlatform();
  const store = useTradeStore();
  const router = useRouter();
  const name = activeAccount?.display_name ?? 'This business';

  if (store.trades == null) {
    return store.error ? <Alert severity="error">{store.error}</Alert> : <PageSkeleton />;
  }

  const waiting = store.trades.filter((trade) => tradePathway(projectTradeView(trade, trade.yourRole)).needsPerson);

  return (
    <Stack spacing={3}>
      <PageHeader
        title={name}
        subtitle="Open shared trades, then any sample walkthroughs that still need a step."
        actions={
          <Button component={Link} href="/platform/trades" variant="contained">
            Trades
          </Button>
        }
      />
      <Stack spacing={1.5}>
        <Typography sx={{ fontWeight: 700 }}>Shared trades</Typography>
        <ServerTradeList openOnly />
      </Stack>
      <Stack spacing={1.5}>
        <Typography sx={{ fontWeight: 700 }}>Sample walkthroughs</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          Kept in this browser only. Nothing in a sample is shared or funded.
        </Typography>
        {waiting.length === 0 && store.trades.length > 0 ? (
          <Typography color="text.secondary">No sample is waiting on a step.</Typography>
        ) : (
          <TradeList
            trades={waiting}
            onStart={() => {
              router.push('/platform/trades');
            }}
            onOpenSample={() => {
              void store.openSample();
            }}
          />
        )}
      </Stack>
    </Stack>
  );
}
