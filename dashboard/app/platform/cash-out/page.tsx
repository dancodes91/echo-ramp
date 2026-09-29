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
      subtitle="You choose the payment method. Rheza does not pick one for you. Approve the payment when it asks."
    />
  );
}

export default function CashOutPage() {
  return (
    <Stack spacing={3}>
      <PageHeader
        title="Cash out"
        subtitle="Bank, PIX, mobile money, or UPI. The receipt keeps the payment reference."
      />
      <PendingBusinessPanel />
      <Suspense fallback={<PageSkeleton />}>
        <CashOutBody />
      </Suspense>
    </Stack>
  );
}
