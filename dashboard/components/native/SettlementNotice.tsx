'use client';

import { Alert, Stack, Typography } from '@mui/material';

import { usePlatformWallets, useSettlementDestination } from '@/lib/query/hooks';

function truncateAddress(address: string): string {
  if (address.length < 12) {
    return address;
  }
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function SettlementNotice({ direction }: { direction: 'onramp' | 'offramp' }) {
  const settlement = useSettlementDestination();
  const wallets = usePlatformWallets();
  const privy = (wallets.data?.wallets ?? []).find((wallet) => wallet.address.startsWith('0x'));
  const dest = settlement.data;

  if (direction === 'offramp') {
    return (
      <Alert severity="info">
        <Stack spacing={0.5}>
          <Typography sx={{ fontSize: '0.9rem' }}>
            Withdraw USDC on Base from the exchange to your Privy wallet
            {privy?.address ? ` (${truncateAddress(privy.address)})` : ''}, then follow the rail
            instructions. That address is yours — not the provider deposit address.
          </Typography>
        </Stack>
      </Alert>
    );
  }

  if (dest?.on_ramp_mode === 'straight_through' && dest.destination_address) {
    return (
      <Alert severity="info">
        USDC on Base will arrive at {truncateAddress(dest.destination_address)}. The destination is
        locked by the host.
      </Alert>
    );
  }

  if (dest?.on_ramp_mode === 'privy_then_forward' && dest.destination_address) {
    return (
      <Alert severity="info">
        On-ramp credits your Privy wallet first. After confirmation, send USDC to the locked host
        address {truncateAddress(dest.destination_address)}.
      </Alert>
    );
  }

  return (
    <Alert severity="info">
      Without a host settlement address, USDC on Base credits your Privy wallet. Honeycoin, Avenia,
      and OnMeta can land on an exchange deposit when the embed supplies one. Privy Bridge/card
      always credits Privy.
    </Alert>
  );
}
