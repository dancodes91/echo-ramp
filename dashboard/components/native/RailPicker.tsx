'use client';

import { Alert, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  listPlatformRails,
  type PlatformRailOption,
} from '@/lib/platformApi';

function isValidAmount(value: string) {
  const trimmed = value.trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(trimmed)) {
    return false;
  }
  return /[1-9]/.test(trimmed);
}

export function RailPicker({ direction }: { direction: 'onramp' | 'offramp' }) {
  const { token, activeAccount } = usePlatform();
  const [amount, setAmount] = useState(direction === 'onramp' ? '500' : '10');
  const [currency, setCurrency] = useState('');
  const [rails, setRails] = useState<PlatformRailOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const accountId = activeAccount?.account_id ?? null;

  const load = async (withAmount: boolean) => {
    if (!token || !accountId) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await listPlatformRails(token, accountId, {
        direction,
        amount: withAmount && isValidAmount(amount) ? amount.trim() : undefined,
        fiat_currency: currency.trim() || undefined,
      });
      setRails(result.rails);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load rails');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, accountId, direction]);

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        You pick the rail. Echo never auto-routes. A pending or failed connection on one
        provider does not disable another.
      </Alert>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <TextField
          label={direction === 'onramp' ? 'Fiat amount' : 'USDC amount'}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          size="small"
        />
        <TextField
          label="Fiat currency"
          placeholder="KES / BRL / INR / USD"
          value={currency}
          onChange={(event) => setCurrency(event.target.value.toUpperCase())}
          size="small"
        />
        <Button variant="outlined" onClick={() => void load(true)} disabled={busy || !isValidAmount(amount)}>
          Compare quotes
        </Button>
      </Stack>
      {error ? <Alert severity="error">{error}</Alert> : null}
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
                  {rail.quote.expires_at ? ` · expires ${new Date(rail.quote.expires_at).toLocaleTimeString()}` : ''}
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
              <Button
                size="small"
                variant={rail.selectable ? 'contained' : 'outlined'}
                component={Link}
                href={rail.href}
              >
                {rail.selectable ? 'Use this rail' : 'View'}
              </Button>
            </Stack>
          </CardContent>
        </Card>
      ))}
    </Stack>
  );
}
