'use client';

import { Alert, Button, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { PageHeader } from '@/components/native/PageHeader';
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
        subtitle="Trades that still need a person."
        actions={
          <Button component={Link} href="/platform/trades" variant="contained">
            Trades
          </Button>
        }
      />
      {waiting.length === 0 && store.trades.length > 0 ? (
        <Typography color="text.secondary">Nothing is waiting. Open Trades to review a closed record or start another.</Typography>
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
  );
}
