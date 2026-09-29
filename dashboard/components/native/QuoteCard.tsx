'use client';

import { Box, Stack, Typography } from '@mui/material';
import { useEffect, useState } from 'react';

import type { PlatformRailQuote } from '@/lib/platformApi';
import { portalAssetSuffix, portalIsCashOut } from '@/lib/portal-language';

function secondsLeft(expiresAt: string): number {
  const ms = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 1000));
}

export function quoteExpired(quote: PlatformRailQuote | null): boolean {
  if (!quote) {
    return true;
  }
  return secondsLeft(quote.expires_at) <= 0;
}

export function QuoteCard({ quote }: { quote: PlatformRailQuote }) {
  const [left, setLeft] = useState(() => secondsLeft(quote.expires_at));

  useEffect(() => {
    setLeft(secondsLeft(quote.expires_at));
    const id = window.setInterval(() => setLeft(secondsLeft(quote.expires_at)), 250);
    return () => window.clearInterval(id);
  }, [quote.expires_at, quote.id]);

  const expired = left <= 0;
  const accountSide = portalAssetSuffix(quote.asset)
    ? `${quote.crypto_amount} ${portalAssetSuffix(quote.asset)}`
    : quote.crypto_amount;
  const cashOut = portalIsCashOut(quote.direction);
  const youSend = cashOut ? accountSide : `${quote.fiat_amount} ${quote.fiat_currency}`;
  const theyReceive = cashOut ? `${quote.fiat_amount} ${quote.fiat_currency}` : accountSide;

  return (
    <Box
      sx={{
        p: 2.75,
        borderRadius: 1,
        border: '1px solid',
        borderColor: expired ? 'warning.main' : 'divider',
        bgcolor: 'background.paperElevation',
      }}
    >
      <Stack direction="row" justifyContent="space-between" spacing={2} sx={{ mb: 1.25 }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }}>Quote</Typography>
        <Typography
          color={expired ? 'warning.main' : 'text.secondary'}
          sx={{ fontSize: '0.75rem', fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}
        >
          {expired ? 'Expired — get a new quote' : `Expires in ${left}s`}
        </Typography>
      </Stack>
      <Stack spacing={0.75}>
        <Row label="You send" value={youSend} />
        <Row label="They receive" value={theyReceive} />
        <Row label="FX" value={`${quote.rate_numerator} / ${quote.rate_denominator}`} />
        <Row label="Fee" value="Included in the quote" />
      </Stack>
    </Box>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" spacing={2}>
      <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
        {label}
      </Typography>
      <Typography
        sx={{
          fontWeight: 700,
          fontSize: '0.85rem',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </Typography>
    </Stack>
  );
}
