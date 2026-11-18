'use client';

import { Alert, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { listAllServerTrades, type ServerTradeListItem } from '@/lib/platformApi';
import { formatUsdFromCents } from '@/lib/trades/model';

const PHASE_LABEL: Record<string, string> = {
  negotiating: 'Negotiating terms',
  terms_locked: 'Terms locked',
  executing: 'In progress',
  frozen: 'Frozen',
  closed: 'Closed',
};

const ROLE_LABEL: Record<ServerTradeListItem['your_role'], string> = {
  importer: 'You are the importer',
  exporter: 'You are the exporter',
  guest: 'You are a guest',
};

const ESCROW_LABEL: Record<string, string> = {
  agreed: 'Escrow not open',
  awaiting_funds: 'Awaiting funding',
  funded: 'Escrow funded on chain',
};

/** Trades stored on the server for the signed-in user, across every workspace they belong to. */
export function ServerTradeList({ openOnly = false }: { openOnly?: boolean }) {
  const { token } = usePlatform();
  const [trades, setTrades] = useState<ServerTradeListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setTrades([]);
      return;
    }
    let cancelled = false;
    void listAllServerTrades(token)
      .then((result) => {
        if (!cancelled) setTrades(result.trades);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : 'Shared trades could not be loaded.');
          setTrades([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (trades == null) {
    return <Typography color="text.secondary">Loading shared trades…</Typography>;
  }
  const shown = openOnly ? trades.filter((trade) => trade.commercial_phase !== 'closed') : trades;

  return (
    <Stack spacing={1.5}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {shown.length === 0 && !error ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          {token ? 'No shared trades yet. Open a workspace with the other business to start one.' : 'Sign in to see shared trades.'}
        </Typography>
      ) : null}
      {shown.map((trade) => {
        const counterparty = trade.your_role === 'exporter' ? trade.importer_name : trade.your_role === 'importer' ? trade.exporter_name : `${trade.importer_name} and ${trade.exporter_name}`;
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
              <Typography sx={{ fontWeight: 700 }}>
                {trade.reference}
                <Typography component="span" color="text.secondary" sx={{ fontWeight: 500 }}>
                  {' '}
                  · {trade.goods}
                </Typography>
              </Typography>
              <Typography sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>USD {formatUsdFromCents(trade.usd_cents)}</Typography>
            </Stack>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              Shared trade · With {counterparty} · {ROLE_LABEL[trade.your_role]} · {PHASE_LABEL[trade.commercial_phase] ?? trade.commercial_phase} ·{' '}
              {ESCROW_LABEL[trade.escrow_status] ?? trade.escrow_status}
              {trade.frozen ? ' · Frozen' : ''}
            </Typography>
          </Stack>
        );
      })}
    </Stack>
  );
}
