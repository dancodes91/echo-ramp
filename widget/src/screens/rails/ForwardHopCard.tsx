import { encodeFunctionData, erc20Abi } from 'viem';
import { useState } from 'react';

import { Alert, Button, Card, ConfirmDialog } from '../../components/ui.js';
import { chainIdFromCaip2, decimalToBaseUnits } from '../../lib/amount.js';
import { isPrivyConfigured } from '../../lib/privy/env.js';
import { useEchoPrivyWallet } from '../../lib/privy/useEchoPrivyWallet.js';
import {
  BASE_USDC_ADDRESS,
  BASE_USDC_DECIMALS,
  SETTLEMENT_CHAIN,
  truncateAddress,
} from '../../lib/settlement.js';

export function ForwardHopCard({
  destinationAddress,
  amount,
  enabled,
}: {
  destinationAddress: string;
  amount: string;
  enabled: boolean;
}) {
  const privy = useEchoPrivyWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const units = decimalToBaseUnits(amount, BASE_USDC_DECIMALS);
      const chainId = chainIdFromCaip2(SETTLEMENT_CHAIN);
      const result = await privy.sendTransaction({
        to: BASE_USDC_ADDRESS as `0x${string}`,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: 'transfer',
          args: [destinationAddress as `0x${string}`, units],
        }),
        ...(chainId ? { chainId } : {}),
      });
      const hash =
        typeof result === 'string' ? result : String((result as { hash?: string }).hash ?? result);
      setTxHash(hash);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Send failed');
    } finally {
      setBusy(false);
    }
  };

  if (!enabled) {
    return null;
  }

  return (
    <Card title="Send to exchange (locked)">
      <p className="echo-muted">
        Destination {truncateAddress(destinationAddress)} · {amount} USDC on Base. This address is
        locked by the host.
      </p>
      {!isPrivyConfigured() ? (
        <Alert variant="info">Connect Privy on this origin to send the forward hop.</Alert>
      ) : txHash ? (
        <Alert variant="success">Sent · {truncateAddress(txHash)}</Alert>
      ) : (
        <Button onClick={() => setConfirmOpen(true)} disabled={busy || !privy.authenticated}>
          Send USDC
        </Button>
      )}
      <ConfirmDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Send USDC"
        rows={[
          { label: 'Amount', value: `${amount} USDC` },
          { label: 'Destination', value: truncateAddress(destinationAddress) },
          { label: 'Chain', value: 'Base' },
        ]}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          void send();
        }}
      />
      {error ? <Alert variant="error">{error}</Alert> : null}
    </Card>
  );
}
