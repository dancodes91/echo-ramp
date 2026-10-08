'use client';

import { Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';

import { ESCROW_STATUS_LABEL, formatUsdFromCents, memberStatus, roleLabel, tradeListItem, type TradeRecord } from '@/lib/trades/model';

export function TradeList({ trades }: { trades: TradeRecord[] }) {
  if (trades.length === 0) {
    return (
      <Typography color="text.secondary">
        No trades yet. Start one to open a thread with the other party.
      </Typography>
    );
  }

  return (
    <Stack spacing={1.5}>
      {trades.map((trade) => {
        const item = tradeListItem(trade);
        return (
          <Stack
            key={item.id}
            component={Link}
            href={`/platform/trades/${item.id}`}
            spacing={1}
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
            <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={2}>
              <Typography sx={{ fontWeight: 700 }}>{item.counterpartyName}</Typography>
              <Typography sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>
                USD {formatUsdFromCents(item.amountCents)}
              </Typography>
            </Stack>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              {item.reference} · {roleLabel(item.yourRole)} · {item.goods}
            </Typography>
            <Typography noWrap sx={{ fontSize: '0.95rem' }}>
              {item.lastMessage}
            </Typography>
            <Stack direction="row" gap={1} flexWrap="wrap" useFlexGap>
              <Chip size="small" label={ESCROW_STATUS_LABEL[memberStatus(trade)]} />
              <Chip size="small" label={`${item.documentCount} documents`} />
              <Chip
                size="small"
                label={`${item.milestonesComplete} of ${item.milestoneCount} milestones complete`}
              />
              {item.yourFinanceRequested ? <Chip size="small" color="primary" label="Finance requested" /> : null}
            </Stack>
          </Stack>
        );
      })}
    </Stack>
  );
}
