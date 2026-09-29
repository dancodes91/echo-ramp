'use client';

import { Button, Stack, Typography } from '@mui/material';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { CorridorWorkspace } from '@/components/native/CorridorWorkspace';
import { RailPicker } from '@/components/native/RailPicker';
import { SettlementNotice } from '@/components/native/SettlementNotice';
import { MoneyFlowStepper } from '@/components/system/MoneyFlowStepper';
import type { PlatformRailOption, PlatformRailOrder } from '@/lib/platformApi';
import { portalPlaceName } from '@/lib/portal-language';
import { isInFlightStatus, isTerminalStatus } from '@/lib/query/inFlight';
import { useRailOrder } from '@/lib/query/hooks';

function stepFor(rail: string | null, order: PlatformRailOrder | null, liveStatus?: string): 0 | 1 | 2 {
  if (!rail) {
    return 0;
  }
  if (!order) {
    return 1;
  }
  const status = (liveStatus ?? order.status).toLowerCase();
  if (isInFlightStatus(status) || isTerminalStatus(status) || status) {
    return 2;
  }
  return 1;
}

export function RailMoneyFlow({
  direction,
  title,
  subtitle,
}: {
  direction: 'onramp' | 'offramp';
  title: string;
  subtitle: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialRail = searchParams.get('rail');
  const [rail, setRail] = useState<string | null>(initialRail);
  const [order, setOrder] = useState<PlatformRailOrder | null>(null);
  const live = useRailOrder(order?.id ?? null);
  const current = live.data ?? order;

  useEffect(() => {
    setRail(initialRail);
    setOrder(null);
  }, [initialRail]);

  const choose = (option: PlatformRailOption) => {
    setOrder(null);
    setRail(option.provider);
    router.replace(
      `${direction === 'onramp' ? '/platform/add-money' : '/platform/cash-out'}?rail=${option.provider}`,
    );
  };

  const step = stepFor(rail, order, current?.status);

  return (
    <Stack spacing={3}>
      <SettlementNotice direction={direction} />
      <MoneyFlowStepper activeStep={step} />
      {!rail ? (
        <Stack spacing={2}>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            {title}
          </Typography>
          <Typography color="text.secondary">{subtitle}</Typography>
          <RailPicker direction={direction} onChoose={choose} />
        </Stack>
      ) : (
        <Stack spacing={2}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h5" sx={{ fontWeight: 700 }}>
              {portalPlaceName(rail)}
            </Typography>
            <Button
              variant="text"
              onClick={() => {
                setRail(null);
                setOrder(null);
                router.replace(direction === 'onramp' ? '/platform/add-money' : '/platform/cash-out');
              }}
            >
              Choose another method
            </Button>
          </Stack>
          <CorridorWorkspace provider={rail} direction={direction} onOrder={setOrder} />
        </Stack>
      )}
    </Stack>
  );
}
