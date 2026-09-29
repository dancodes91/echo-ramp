'use client';

import { Stack } from '@mui/material';
import { Suspense } from 'react';

import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { RailMoneyFlow } from '@/components/native/RailMoneyFlow';
import { PageSkeleton } from '@/components/system/QueryState';

function AddMoneyBody() {
  return (
    <RailMoneyFlow
      direction="onramp"
      title="Choose how money arrives"
      subtitle="You choose the payment method. Rheza does not pick one for you. A pending method does not block another."
    />
  );
}

export default function AddMoneyPage() {
  return (
    <Stack spacing={3}>
      <PageHeader
        title="Add money"
        subtitle="Card, a named account, or a country you choose. Then follow the instructions."
      />
      <PendingBusinessPanel />
      <Suspense fallback={<PageSkeleton />}>
        <AddMoneyBody />
      </Suspense>
    </Stack>
  );
}
