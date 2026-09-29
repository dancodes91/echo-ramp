'use client';

import { Stack } from '@mui/material';

import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PrivyEarnPanel } from '@/components/native/PrivyEarnPanel';

export default function EarnPage() {
  return (
    <Stack spacing={3}>
      <PageHeader
        title="Earn"
        subtitle="Interest on money held in this account"
      />
      <PendingBusinessPanel />
      <PrivyEarnPanel />
    </Stack>
  );
}
