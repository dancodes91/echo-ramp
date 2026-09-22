'use client';

import { Callout } from '@/components/native/Callout';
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
      <Callout tone="locked" title="Where USDC comes from">
        Withdraw USDC on Base from the exchange to your wallet
        {privy?.address ? ` (${truncateAddress(privy.address)})` : ''}, then follow the rail
        instructions. That address is yours — not the provider’s deposit address.
      </Callout>
    );
  }

  if (dest?.on_ramp_mode === 'straight_through' && dest.destination_address) {
    return (
      <Callout tone="locked" title="Where USDC arrives">
        USDC on Base will arrive at {truncateAddress(dest.destination_address)}. The destination is
        locked by the host.
      </Callout>
    );
  }

  if (dest?.on_ramp_mode === 'privy_then_forward' && dest.destination_address) {
    return (
      <Callout tone="info" title="Two-step settlement">
        On-ramp credits your wallet first. After confirmation, send USDC to the locked host address{' '}
        {truncateAddress(dest.destination_address)}.
      </Callout>
    );
  }

  return (
    <Callout tone="info" title="Settlement">
      USDC on Base credits your Rheza wallet unless the host locked an exchange deposit. Bridge and
      card always credit your wallet.
    </Callout>
  );
}
