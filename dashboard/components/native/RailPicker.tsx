'use client';

import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { AmountField } from '@/components/system/AmountField';
import { QueryState } from '@/components/system/QueryState';
import { isValidAmount } from '@/lib/forms/amount';
import type { PlatformRailOption } from '@/lib/platformApi';
import { portalFeeLabel, portalOffering, portalQuoteLine } from '@/lib/portal-language';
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
      <Callout tone="info">
        You choose the payment method. Rheza does not pick one for you. A pending method does not
        block another.
      </Callout>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems="flex-start">
        <Box sx={{ flex: 1, minWidth: 160 }}>
          <AmountField
            label="Amount"
            value={amount}
            onChange={setAmount}
          />
        </Box>
        <TextField
          label="Currency"
          placeholder="KES / BRL / INR / USD"
          value={currency}
          onChange={(event) => setCurrency(event.target.value.toUpperCase())}
          helperText=" "
          sx={{ flex: 1, minWidth: 160 }}
        />
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            flexShrink: 0,
            height: 48,
          }}
        >
          <Button
            variant="outlined"
            onClick={() => setCompare(true)}
            disabled={!isValidAmount(amount)}
          >
            Compare quotes
          </Button>
        </Box>
      </Stack>
      <QueryState
        isPending={railsQuery.isPending}
        isError={railsQuery.isError}
        error={railsQuery.error}
        onRetry={() => void railsQuery.refetch()}
        isEmpty={rails.length === 0}
        emptyTitle="No payment methods listed"
        emptyDescription="Payment methods should be listed here. Retry if this is empty."
      >
        <Stack spacing={1.5}>
          {rails.map((rail) => {
            const copy = portalOffering(rail.provider, rail.capability);
            return (
            <Box
              key={`${rail.provider}:${rail.capability}`}
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', md: '1.4fr 1fr 1fr auto' },
                gap: 1.5,
                alignItems: 'center',
                p: 2.5,
                borderRadius: 1,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.paperElevation',
              }}
            >
              <Box>
                <Typography sx={{ fontWeight: 700 }}>
                  {copy.title} · {copy.method}
                </Typography>
                <Typography color="text.secondary">
                  Connection · {rail.connection_status}
                  {rail.blocker ? ` · ${rail.blocker.replaceAll('_', ' ')}` : ''}
                </Typography>
              </Box>
              <Typography color="text.secondary">
                Fee · {portalFeeLabel(rail.fee_band)}
                {copy.hint ? ` · ${copy.hint}` : ''}
              </Typography>
              <Typography
                sx={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontVariantNumeric: 'tabular-nums',
                  textAlign: { md: 'right' },
                }}
              >
                {rail.quote
                  ? portalQuoteLine(rail.quote.fiat_amount, rail.quote.fiat_currency, rail.quote.crypto_amount)
                  : rail.quote_error ?? 'Quote after compare'}
              </Typography>
              {onChoose ? (
                <Button
                  variant={rail.selectable ? 'contained' : 'outlined'}
                  onClick={() => onChoose(rail)}
                >
                  {rail.selectable ? 'Use this' : 'View'}
                </Button>
              ) : (
                <Button
                  variant={rail.selectable ? 'contained' : 'outlined'}
                  component={Link}
                  href={rail.href}
                >
                  {rail.selectable ? 'Use this' : 'View'}
                </Button>
              )}
            </Box>
            );
          })}
        </Stack>
      </QueryState>
    </Stack>
  );
}
