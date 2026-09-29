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
  const account = (wallets.data?.wallets ?? []).find((wallet) => wallet.address.startsWith('0x'));
  const dest = settlement.data;

  if (direction === 'offramp') {
    return (
      <Callout tone="locked" title="Where the money leaves">
        The payout starts from this account
        {account?.address ? ` (${truncateAddress(account.address)})` : ''}. Follow the instructions
        for the payment method you chose.
      </Callout>
    );
  }

  if (dest?.on_ramp_mode === 'straight_through' && dest.destination_address) {
    return (
      <Callout tone="locked" title="Where the money arrives">
        The payment arrives at {truncateAddress(dest.destination_address)}. That destination is
        locked for this payment.
      </Callout>
    );
  }

  if (dest?.on_ramp_mode === 'privy_then_forward' && dest.destination_address) {
    return (
      <Callout tone="info" title="Two-step settlement">
        The payment credits this account first. After it arrives, send it to{' '}
        {truncateAddress(dest.destination_address)}.
      </Callout>
    );
  }

  return (
    <Callout tone="info" title="Settlement">
      The payment credits this account unless a destination was locked for it. Card and bank always
      credit this account.
    </Callout>
  );
}
