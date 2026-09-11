import { Alert } from '../../components/ui.js';
import type { SettlementDestination } from '../../api/rails-types.js';
import { truncateAddress } from '../../lib/settlement.js';

export function SettlementBanner({
  direction,
  settlement,
  privyAddress,
}: {
  direction: 'onramp' | 'offramp';
  settlement: SettlementDestination | null;
  privyAddress: string | null;
}) {
  if (direction === 'offramp') {
    if (!privyAddress) {
      return (
        <Alert variant="info">
          Off-ramp: withdraw USDC from the exchange to your Privy wallet, then follow the rail
          instructions. That address is yours — not the provider's deposit address.
        </Alert>
      );
    }
    return (
      <Alert variant="info">
        Send USDC on Base from the exchange to your wallet {truncateAddress(privyAddress)}. Then
        follow the rail instructions to move it to the provider. This is your address, not the
        provider's.
      </Alert>
    );
  }

  if (settlement?.on_ramp_mode === 'straight_through' && settlement.destination_address) {
    return (
      <Alert variant="info">
        USDC on Base will arrive at {truncateAddress(settlement.destination_address)}. The host
        locked this destination; it cannot be edited.
      </Alert>
    );
  }

  if (settlement?.on_ramp_mode === 'privy_then_forward' && settlement.destination_address) {
    return (
      <Alert variant="info">
        USDC lands in your Privy wallet first. After the on-ramp confirms, send it to the locked
        host address {truncateAddress(settlement.destination_address)}.
      </Alert>
    );
  }

  return (
    <Alert variant="info">
      USDC on Base settles to your Privy wallet unless the host supplied an exchange deposit
      address.
    </Alert>
  );
}
