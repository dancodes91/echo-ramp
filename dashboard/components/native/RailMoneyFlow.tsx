'use client';

import { Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { CorridorWorkspace } from '@/components/native/CorridorWorkspace';
import { RailPicker } from '@/components/native/RailPicker';
import { SettlementNotice } from '@/components/native/SettlementNotice';
import { MoneyFlowStepper } from '@/components/system/MoneyFlowStepper';
import type { PlatformRailOption, PlatformRailOrder } from '@/lib/platformApi';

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

  const step: 0 | 1 | 2 = order ? 2 : rail ? 1 : 0;

  return (
    <Stack spacing={3}>
      <SettlementNotice direction={direction} />
      <MoneyFlowStepper activeStep={step} />
      {!rail ? (
        <Card>
          <CardContent>
            <Typography variant="h6" sx={{ mb: 1 }}>
              {title}
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 2, fontSize: '0.9rem' }}>
              {subtitle}
            </Typography>
            <RailPicker direction={direction} onChoose={choose} />
          </CardContent>
        </Card>
      ) : (
        <Stack spacing={2}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h6" sx={{ textTransform: 'capitalize' }}>
              {rail.replaceAll('_', ' ')}
            </Typography>
            <Button
              size="small"
              variant="text"
              onClick={() => {
                setRail(null);
                setOrder(null);
                router.replace(direction === 'onramp' ? '/platform/add-money' : '/platform/cash-out');
              }}
            >
              Choose a different rail
            </Button>
          </Stack>
          <CorridorWorkspace provider={rail} direction={direction} onOrder={setOrder} />
        </Stack>
      )}
    </Stack>
  );
}
