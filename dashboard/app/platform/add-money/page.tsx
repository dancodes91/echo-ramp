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
      subtitle="You pick the rail. Rheza never auto-routes. A pending or failed connection does not disable another working one."
    />
  );
}

export default function AddMoneyPage() {
  return (
    <Stack spacing={3}>
      <PageHeader
        title="Add money"
        subtitle="Card, named deposit, or a corridor you choose — then pay the instructions and wait for confirmation."
      />
      <PendingBusinessPanel />
      <Suspense fallback={<PageSkeleton />}>
        <AddMoneyBody />
      </Suspense>
    </Stack>
  );
}
