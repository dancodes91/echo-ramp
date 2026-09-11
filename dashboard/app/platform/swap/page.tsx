'use client';

import { Stack } from '@mui/material';

import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PrivySwapPanel } from '@/components/native/PrivySwapPanel';

export default function SwapPage() {
  return (
    <Stack spacing={3}>
      <PageHeader title="Swap" subtitle="Exchange tokens in your own Privy wallet" />
      <PendingBusinessPanel />
      <PrivySwapPanel />
    </Stack>
  );
}
