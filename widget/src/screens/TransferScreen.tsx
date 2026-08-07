import { useState } from 'react';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card, Field, TextInput } from '../components/ui.js';
import { plainAmount } from '../lib/format.js';
import type { ClientSession, TransferResponse } from '../types.js';

interface TransferScreenProps {
  api: ApiClient;
  session: ClientSession;
  onRefresh: () => Promise<void>;
}

export function TransferScreen({ api, session, onRefresh }: TransferScreenProps) {
  const [transfer, setTransfer] = useState<TransferResponse | null>(null);
  const [amount, setAmount] = useState(plainAmount(session.amount));
  const [txHash, setTxHash] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const source = session.wallets[0];
  const destination = session.wallets[1];

  const initiate = async () => {
    if (!source || !destination) {
      setError('Two wallets are required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.initiateTransfer({
        source_wallet_id: source.id,
        destination_wallet_id: destination.id,
        amount,
      });
      setTransfer(created);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initiate transfer');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!transfer) {
      return;
    }
    const hash = txHash.trim();
    if (hash.length < 8) {
      setError('Paste the XRPL transaction hash from the broadcast step (at least 8 characters).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api.confirmTransfer(transfer.transfer_id, hash);
      setTransfer(updated);
      if (updated.status === 'failed') {
        setError(
          'On-chain verification failed — the transaction was not found on XRPL or does not match this transfer.',
        );
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm transfer');
      // Local state can go stale (e.g. transfer already failed server-side) —
      // resync so the retry path renders.
      try {
        const fresh = await api.getTransfer(transfer.transfer_id);
        setTransfer(fresh);
      } catch {
        // keep existing state
      }
    } finally {
      setBusy(false);
    }
  };

  const restart = () => {
    setTransfer(null);
    setTxHash('');
    setError(null);
  };

  return (
    <Card title="Wallet-to-wallet transfer">
      <Alert variant="info">
        Send {session.source_asset} from your source wallet to your destination wallet on XRPL. You broadcast the
        transaction — Echo verifies and records it.
      </Alert>
      <p className="echo-muted">
        From: <span className="echo-code">{source?.address}</span>
      </p>
      <p className="echo-muted">
        To: <span className="echo-code">{destination?.address}</span>
      </p>
      {!transfer && (
        <>
          <Field label="Amount">
            <TextInput value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Button onClick={() => void initiate()} disabled={busy}>
            {busy ? 'Starting…' : 'Start transfer'}
          </Button>
        </>
      )}
      {transfer && transfer.status !== 'completed' && transfer.status !== 'failed' && (
        <>
          <p className="echo-muted">Status: {transfer.status}</p>
          <Field label="Transaction hash">
            <TextInput value={txHash} onChange={(e) => setTxHash(e.target.value)} placeholder="After you send on XRPL" />
          </Field>
          <Button onClick={() => void confirm()} disabled={busy || txHash.trim().length < 8}>
            {busy ? 'Verifying…' : 'Confirm on-chain send'}
          </Button>
        </>
      )}
      {error && <Alert variant="error">{error}</Alert>}
      {transfer?.status === 'failed' && (
        <Button onClick={restart} disabled={busy}>
          Start a new transfer
        </Button>
      )}
    </Card>
  );
}
