import { useState } from 'react';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card, Field, TextInput } from '../components/ui.js';
import { isDemoSession, randomXrplAddress } from '../lib/demo-defaults.js';
import { isValidXrplAddress } from '../lib/xrpl.js';
import type { ClientSession } from '../types.js';

interface WalletScreenProps {
  api: ApiClient;
  session: ClientSession;
  onDone: () => void;
}

export function WalletScreen({ api, session, onDone }: WalletScreenProps) {
  const demo = isDemoSession(session);
  const [address, setAddress] = useState(demo ? randomXrplAddress() : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isW2w = session.direction === 'wallet_to_wallet';
  const minWallets = isW2w ? 2 : 1;

  const register = async () => {
    setError(null);
    if (!isValidXrplAddress(address)) {
      setError('Enter a valid XRPL address (starts with r).');
      return;
    }
    setBusy(true);
    try {
      await api.registerWallet({ address: address.trim(), asset: session.source_asset });
      // W2W needs a second wallet — offer a fresh demo address for it.
      setAddress(demo ? randomXrplAddress() : '');
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register wallet');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={isW2w ? 'Register wallets' : 'Your RLUSD wallet'}>
      <Alert variant="info">
        {isW2w
          ? 'Add two XRPL wallets — source and destination. Echo never holds your keys or funds.'
          : 'Provide the XRPL wallet you control. You will send or receive RLUSD from this address.'}
      </Alert>
      {session.wallets.length > 0 && (
        <ul className="echo-list">
          {session.wallets.map((w) => (
            <li key={w.id}>
              <span className="echo-code">{w.address}</span>
            </li>
          ))}
        </ul>
      )}
      {session.wallets.length < minWallets && (
        <>
          <Field label="XRPL address">
            <TextInput
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="r..."
              autoComplete="off"
            />
          </Field>
          {error && <Alert variant="error">{error}</Alert>}
          <Button onClick={register} disabled={busy}>
            {busy ? 'Saving…' : 'Add wallet'}
          </Button>
        </>
      )}
      {session.wallets.length >= minWallets && (
        <Button onClick={onDone}>Continue</Button>
      )}
    </Card>
  );
}
