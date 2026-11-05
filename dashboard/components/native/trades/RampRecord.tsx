'use client';

import { Box, Button, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { readServerTrade, recordServerRamp } from '@/lib/platformApi';
import { formatUsdFromCents, parseUsdToCents } from '@/lib/trades/model';
import { WINDOW } from '@/lib/trades/window';

export function RampRecord({ tradeId, canRecord }: { tradeId: string; canRecord: boolean }) {
  const { token } = usePlatform();
  const [amount, setAmount] = useState('');
  const [records, setRecords] = useState<{ id: string; usd_cents: string; status: string }[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void readServerTrade(token, tradeId)
      .then((response) => {
        if (!cancelled) setRecords(response.trade.ramp_records ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [token, tradeId]);

  async function record() {
    if (!token) return;
    const cents = parseUsdToCents(amount);
    if (!cents) {
      setNotice('Enter a USD amount.');
      return;
    }
    setPending(true);
    try {
      const saved = await recordServerRamp(token, tradeId, cents);
      setRecords((current) => [...current, { id: saved.id, usd_cents: saved.usd_cents, status: saved.status }]);
      setAmount('');
      setNotice('Recorded. This is not an N3XT payment and it does not fund escrow. Withdrawal, embedded onboarding, and NDDID are pending provider confirmation.');
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : 'The USD record was not stored.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Box component="section" aria-label="USD ramp" sx={{ bgcolor: WINDOW.card, borderRadius: '8px', p: 3, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: WINDOW.faint }}>
        USD ramp
      </Typography>
      <Typography sx={{ color: WINDOW.muted, maxWidth: '72ch' }}>
        N3XT records a USD amount. Rheza keeps escrow on the trade Safe. Withdrawal, embedded onboarding, and NDDID stay pending provider confirmation.
      </Typography>
      {records.map((record) => (
        <Typography key={record.id} sx={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: WINDOW.text }}>
          {formatUsdFromCents(record.usd_cents)} · recorded
        </Typography>
      ))}
      {canRecord ? (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>
          <TextField
            size="small"
            label="USD amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            sx={{ width: { xs: '100%', sm: 180 }, '& .MuiInputBase-root': { color: WINDOW.text } }}
          />
          <Button variant="contained" disabled={pending} onClick={() => void record()} sx={{ minHeight: 44 }}>
            Record USD
          </Button>
        </Box>
      ) : null}
      {notice ? <Typography sx={{ color: WINDOW.muted }}>{notice}</Typography> : null}
    </Box>
  );
}
