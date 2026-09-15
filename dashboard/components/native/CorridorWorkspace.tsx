'use client';

import { Button, Stack } from '@mui/material';
import Link from 'next/link';

import { AveniaCorridorPanel } from '@/components/native/AveniaCorridorPanel';
import { HoneycoinCorridorPanel } from '@/components/native/HoneycoinCorridorPanel';
import { OnMetaCorridorPanel } from '@/components/native/OnMetaCorridorPanel';
import { PrivyFundingPanel } from '@/components/native/PrivyFundingPanel';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import type { PlatformRailOrder } from '@/lib/platformApi';

const COMING_SOON = new Set(['lydiam', 'bcb', 'ripple_otc']);

export function CorridorWorkspace({
  provider,
  direction,
  onOrder,
}: {
  provider: string;
  direction: 'onramp' | 'offramp';
  onOrder?: (order: PlatformRailOrder) => void;
}) {
  if (provider === 'privy') {
    return <PrivyFundingPanel direction={direction === 'onramp' ? 'on_ramp' : 'off_ramp'} />;
  }
  if (provider === 'honeycoin') {
    return <HoneycoinCorridorPanel fixedDirection={direction} onOrder={onOrder} />;
  }
  if (provider === 'avenia') {
    return <AveniaCorridorPanel fixedDirection={direction} onOrder={onOrder} />;
  }
  if (provider === 'onmeta') {
    return <OnMetaCorridorPanel fixedDirection={direction} onOrder={onOrder} />;
  }
  if (COMING_SOON.has(provider)) {
    return (
      <NotConfiguredState
        title={`${provider} is catalog-only`}
        description="This rail is listed so you can choose it later. Rheza does not auto-route onto another working rail while this one is pending."
        action={
          <Button size="small" variant="outlined" component={Link} href="/platform/connections">
            Open Connections
          </Button>
        }
      />
    );
  }
  return (
    <Stack>
      <NotConfiguredState
        title="Unknown rail"
        description="This picker option is not implemented as a money screen."
      />
    </Stack>
  );
}
