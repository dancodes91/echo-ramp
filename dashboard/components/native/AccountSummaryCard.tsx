'use client';

import { Box, Card, CardContent, Stack, Typography } from '@mui/material';

import { formatMoney } from '@/components/native/MoneyHero';

function SummaryBar({
  label,
  value,
  filled,
  color,
}: {
  label: string;
  value: string;
  filled: boolean;
  color: string;
}) {
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" spacing={2} sx={{ mb: 0.75 }}>
        <Typography sx={{ fontWeight: 600, fontSize: '0.85rem' }}>{label}</Typography>
        <Typography
          sx={{
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontVariantNumeric: 'tabular-nums',
            fontWeight: 700,
            fontSize: '0.85rem',
          }}
        >
          {value}
        </Typography>
      </Stack>
      <Box sx={{ height: 8, borderRadius: '4px', bgcolor: 'background.paperElevation', overflow: 'hidden' }}>
        <Box
          sx={{
            width: filled ? '100%' : 0,
            height: '100%',
            bgcolor: color,
            borderRadius: '4px',
          }}
        />
      </Box>
    </Box>
  );
}

export function AccountSummaryCard({
  headlineAmount,
  headlineCurrency,
  walletAmount,
  cashAmount,
  cashCurrency,
}: {
  headlineAmount: string | null;
  headlineCurrency: string;
  walletAmount: string | null;
  cashAmount: string | null;
  cashCurrency: string;
}) {
  const cashKnown = cashAmount != null && cashAmount !== '';

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="flex-start"
          spacing={2}
          sx={{ mb: 3 }}
        >
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: '1.05rem' }}>Account summary</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.35 }}>
              Balances now · not net worth
            </Typography>
          </Box>
          <Box sx={{ textAlign: 'right' }}>
            <Typography
              sx={{
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontVariantNumeric: 'tabular-nums',
                fontWeight: 700,
                fontSize: '1.5rem',
                letterSpacing: '-0.03em',
              }}
            >
              {formatMoney(headlineAmount, headlineCurrency)}
            </Typography>
          </Box>
        </Stack>
        <Stack spacing={2}>
          <SummaryBar
            label="Wallet"
            value={walletAmount != null ? formatMoney(walletAmount, 'USDC') : '—'}
            filled={walletAmount != null}
            color="#F59E0B"
          />
          <SummaryBar
            label="Cash"
            value={cashKnown ? formatMoney(cashAmount, cashCurrency) : '—'}
            filled={cashKnown}
            color="primary.main"
          />
        </Stack>
      </CardContent>
    </Card>
  );
}
