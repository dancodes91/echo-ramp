'use client';

import { Stack } from '@mui/material';

import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PrivySwapPanel } from '@/components/native/PrivySwapPanel';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { isPrivyConfigured } from '@/lib/privy';

export default function SwapPage() {
  return (
    <Stack spacing={3}>
      <PageHeader title="Exchange" subtitle="Exchange amounts held on this account" />
      <PendingBusinessPanel />
      {isPrivyConfigured() ? (
        <PrivySwapPanel />
      ) : (
        <NotConfiguredState
          title="Exchange is not available"
          description="Exchange runs on this account. Rheza does not hold the money."
        />
      )}
    </Stack>
  );
}
