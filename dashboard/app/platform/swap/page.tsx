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
      <PageHeader title="Swap" subtitle="Exchange tokens in your own Privy wallet" />
      <PendingBusinessPanel />
      {isPrivyConfigured() ? (
        <PrivySwapPanel />
      ) : (
        <NotConfiguredState
          title="Swap needs a Privy wallet"
          description="Set NEXT_PUBLIC_PRIVY_APP_ID. Rheza never holds the tokens; the quote and swap stay on the user's wallet."
        />
      )}
    </Stack>
  );
}
