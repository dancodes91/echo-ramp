'use client';

import { Stack } from '@mui/material';
import { Suspense } from 'react';

import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { RailMoneyFlow } from '@/components/native/RailMoneyFlow';
import { PageSkeleton } from '@/components/system/QueryState';

function CashOutBody() {
  return (
    <RailMoneyFlow
      direction="offramp"
      title="Choose how money leaves"
      subtitle="You pick the rail. Rheza never auto-routes. Send the exact amount from your Privy wallet when the rail asks for it."
    />
  );
}

export default function CashOutPage() {
  return (
    <Stack spacing={3}>
      <PageHeader
        title="Cash out"
        subtitle="Payout bank, PIX, mobile money, or UPI — you choose. Confirmation includes a receipt and explorer link when a hash exists."
      />
      <PendingBusinessPanel />
      <Suspense fallback={<PageSkeleton />}>
        <CashOutBody />
      </Suspense>
    </Stack>
  );
}
