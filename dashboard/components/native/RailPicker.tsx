'use client';

import { Alert, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

import { AmountField } from '@/components/system/AmountField';
import { QueryState } from '@/components/system/QueryState';
import { isValidAmount } from '@/lib/forms/amount';
import type { PlatformRailOption } from '@/lib/platformApi';
import { usePlatformRails } from '@/lib/query/hooks';

export function RailPicker({
  direction,
  onChoose,
}: {
  direction: 'onramp' | 'offramp';
  onChoose?: (rail: PlatformRailOption) => void;
}) {
  const [amount, setAmount] = useState(direction === 'onramp' ? '500' : '10');
  const [currency, setCurrency] = useState('');
  const [compare, setCompare] = useState(false);

  const railsQuery = usePlatformRails({
    direction,
    amount: compare && isValidAmount(amount) ? amount.trim() : undefined,
    fiat_currency: currency.trim() || undefined,
  });
  const rails = railsQuery.data?.rails ?? [];

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        You pick the rail. Echo never auto-routes. A pending or failed connection on one
        provider does not disable another.
      </Alert>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <AmountField
          label={direction === 'onramp' ? 'Fiat amount' : 'USDC amount'}
          value={amount}
          onChange={setAmount}
        />
        <TextField
          label="Fiat currency"
          placeholder="KES / BRL / INR / USD"
          value={currency}
          onChange={(event) => setCurrency(event.target.value.toUpperCase())}
          size="small"
        />
        <Button
          variant="outlined"
          onClick={() => setCompare(true)}
          disabled={!isValidAmount(amount)}
        >
          Compare quotes
        </Button>
      </Stack>
      <QueryState
        isPending={railsQuery.isPending}
        isError={railsQuery.isError}
        error={railsQuery.error}
        onRetry={() => void railsQuery.refetch()}
        isEmpty={rails.length === 0}
        emptyTitle="No rails listed"
        emptyDescription="The picker should always list capable rails. Retry if this is empty."
      >
        {rails.map((rail) => (
          <Card key={`${rail.provider}:${rail.capability}`} variant="outlined">
            <CardContent>
              <Stack spacing={0.75}>
                <Typography sx={{ fontWeight: 700 }}>
                  {rail.display_name} · {rail.region}
                </Typography>
                <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                  Fee band · {rail.fee_band} · {rail.settlement_hint}
                </Typography>
                <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                  Connection · {rail.connection_status}
                  {rail.blocker ? ` · ${rail.blocker.replaceAll('_', ' ')}` : ''}
                </Typography>
                {rail.quote ? (
                  <Typography sx={{ fontSize: '0.9rem' }}>
                    {rail.quote.fiat_amount} {rail.quote.fiat_currency} ↔ {rail.quote.crypto_amount}{' '}
                    {rail.quote.asset}
                    {rail.quote.expires_at
                      ? ` · expires ${new Date(rail.quote.expires_at).toLocaleTimeString()}`
                      : ''}
                  </Typography>
                ) : null}
                {rail.uptime ? (
                  <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                    Uptime · {rail.uptime.currency} · {rail.uptime.overall_status}
                  </Typography>
                ) : null}
                {rail.limits?.note ? (
                  <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                    Limits · remaining {rail.limits.remaining_amount ?? 'n/a'} · {rail.limits.note}
                  </Typography>
                ) : null}
                {rail.quote_error ? <Alert severity="warning">{rail.quote_error}</Alert> : null}
                {onChoose ? (
                  <Button
                    size="small"
                    variant={rail.selectable ? 'contained' : 'outlined'}
                    onClick={() => onChoose(rail)}
                  >
                    {rail.selectable ? 'Use this rail' : 'View'}
                  </Button>
                ) : (
                  <Button
                    size="small"
                    variant={rail.selectable ? 'contained' : 'outlined'}
                    component={Link}
                    href={rail.href}
                  >
                    {rail.selectable ? 'Use this rail' : 'View'}
                  </Button>
                )}
              </Stack>
            </CardContent>
          </Card>
        ))}
      </QueryState>
    </Stack>
  );
}
