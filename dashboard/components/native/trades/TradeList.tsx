'use client';

import { Button, Stack, Typography } from '@mui/material';
import Link from 'next/link';

import { ESCROW_STATUS_LABEL, formatUsdFromCents, projectTradeView, type TradeRecord } from '@/lib/trades/model';
import { tradePathway, viewerRoleTitle } from '@/lib/trades/pathway';

export function TradeList({
  trades,
  onOpenSample,
  onStart,
}: {
  trades: TradeRecord[];
  onOpenSample: () => void;
  onStart: () => void;
}) {
  if (trades.length === 0) {
    return (
      <Stack spacing={2} sx={{ p: 2, borderRadius: '8px', border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Typography color="text.secondary">No demonstration trades in this browser yet. These are not funded escrow.</Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button variant="outlined" onClick={onStart}>
            Create demo trade
          </Button>
          <Button variant="outlined" onClick={onOpenSample}>
            View demo trade
          </Button>
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack spacing={1.5}>
      {trades.map((trade) => {
        const view = projectTradeView(trade, trade.yourRole);
        const pathway = tradePathway(view);
        return (
          <Stack
            key={trade.id}
            component={Link}
            href={`/platform/trades/${trade.id}`}
            spacing={0.75}
            sx={{
              p: 2,
              textDecoration: 'none',
              color: 'inherit',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: 'background.paper',
              '&:hover': { borderColor: 'primary.main' },
            }}
          >
            <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" gap={1}>
              <BoxTitle reference={trade.reference} goods={trade.goods} />
              <Typography sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>
                USD {formatUsdFromCents(trade.amountCents)}
              </Typography>
            </Stack>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              Demonstration · not funded escrow · {trade.counterpartyName} · {viewerRoleTitle(trade.yourRole)} · {ESCROW_STATUS_LABEL[view.memberStatus]}
            </Typography>
            <Typography sx={{ fontWeight: 700, fontSize: '0.95rem' }}>{pathway.placeLine}</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              {pathway.actorLine}
            </Typography>
          </Stack>
        );
      })}
    </Stack>
  );
}

function BoxTitle({ reference, goods }: { reference: string; goods: string }) {
  return (
    <Typography sx={{ fontWeight: 700 }}>
      {reference}
      <Typography component="span" color="text.secondary" sx={{ fontWeight: 500 }}>
        {' '}
        · {goods}
      </Typography>
    </Typography>
  );
}
