'use client';

import { Button, Card, CardContent, Stack, Typography } from '@mui/material';
import Link from 'next/link';

import { projectFinanceView } from '@/lib/finance/model';
import { useFinanceStore } from '@/lib/finance/use-finance';
import { formatUsdFromCents } from '@/lib/trades/model';

export function FinanceHomeCard() {
  const store = useFinanceStore();
  const view = store.book ? projectFinanceView(store.book, 'supplier') : null;
  const limit = view?.supplierLimitCents;
  const drawn = view?.supplierInUseCents;

  return (
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
          <Stack spacing={0.5}>
            <Typography variant="h6">Finance</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.875rem' }}>
              {limit && drawn
                ? `Supplier limit USD ${formatUsdFromCents(limit)} · USD ${formatUsdFromCents(drawn)} drawn`
                : 'Limits and invoices for this account.'}
            </Typography>
          </Stack>
          <Button component={Link} href="/platform/finance" variant="text">
            Open finance
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
