import { useCallback, useEffect, useState } from 'react';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card, Field, TextInput } from '../components/ui.js';
import { usePalisadeWallet } from '../hooks/usePalisadeWallet.js';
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
  const palisade = usePalisadeWallet();
  const [address, setAddress] = useState(demo ? randomXrplAddress() : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [manualRequested, setManualRequested] = useState(false);
  const isW2w = session.direction === 'wallet_to_wallet';
  const minWallets = isW2w ? 2 : 1;
  const needsWallet = session.wallets.length < minWallets;

  const registerAddress = useCallback(
    async (value: string) => {
      setError(null);
      const trimmed = value.trim();
      if (!isValidXrplAddress(trimmed)) {
        setError('Enter a valid XRPL address (starts with r).');
        return;
      }
      setBusy(true);
      try {
        await api.registerWallet({ address: trimmed, asset: session.source_asset });
        // W2W needs a second wallet — offer a fresh demo address for it.
        setAddress(demo ? randomXrplAddress() : '');
        await onDone();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to register wallet');
      } finally {
        setBusy(false);
      }
    },
    [api, demo, onDone, session.source_asset],
  );

  const connectedAddress = palisade.wallet?.Address ?? null;
  const palisadeRegistered = connectedAddress
    ? session.wallets.some((w) => w.address === connectedAddress)
    : false;

  // Populate the confirm field when Palisade connects — do not auto-register.
  // The user must explicitly confirm the address before the session advances.
  useEffect(() => {
    if (!connectedAddress) {
      return;
    }
    if (!isValidXrplAddress(connectedAddress)) {
      setError('Your wallet returned an address Echo cannot use yet — v1 supports XRPL only.');
      return;
    }
    setAddress(connectedAddress);
    setError(null);
  }, [connectedAddress]);

  // In a wallet-to-wallet flow one connect yields one address, so the second
  // wallet always comes from manual entry.
  const showManual =
    !palisade.configured ||
    manualRequested ||
    palisade.cookiesBlocked ||
    Boolean(connectedAddress) ||
    (isW2w && session.wallets.length >= 1);
  const showPalisade = palisade.configured && !palisadeRegistered;
  const connecting = palisade.status === 'connecting';
  const fromPalisade = connectedAddress != null && address.trim() === connectedAddress.trim();

  return (
    <Card title={isW2w ? 'Register wallets' : 'Your RLUSD wallet'}>
      <Alert variant="info">
        {isW2w
          ? 'Add two XRPL wallets — source and destination. Echo never holds your keys or funds.'
          : palisade.configured
            ? 'Create a passkey-secured wallet, or use an XRPL wallet you already control. Confirm the address below before continuing. Echo never holds your keys or funds.'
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
      {needsWallet && (
        <>
          {showPalisade && (
            <>
              {palisade.cookiesBlocked && (
                <Alert variant="error">
                  Your browser is blocking storage for this embedded window, so a passkey wallet
                  cannot stay connected. Allow cookies for this site, or use your own XRPL address
                  below.
                </Alert>
              )}
              <Button onClick={palisade.connect} disabled={busy || connecting}>
                {connecting
                  ? 'Waiting for wallet…'
                  : connectedAddress
                    ? 'Reconnect wallet'
                    : 'Create or connect wallet'}
              </Button>
              <p className="echo-muted">
                Opens a secure Palisade window. You approve with a passkey on your device — the keys
                never leave your control.
              </p>
              {palisade.error && <Alert variant="error">{palisade.error}</Alert>}
            </>
          )}
          {showPalisade && !showManual && (
            <Button variant="secondary" onClick={() => setManualRequested(true)} disabled={busy}>
              Use my own XRPL address
            </Button>
          )}
          {showManual && (
            <>
              <Field label="XRPL address">
                <TextInput
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="r..."
                  autoComplete="off"
                  readOnly={fromPalisade}
                />
              </Field>
              {fromPalisade && (
                <p className="echo-muted">
                  Connected wallet loaded above — confirm to register it for this session.
                </p>
              )}
              <Button onClick={() => void registerAddress(address)} disabled={busy || !address.trim()}>
                {busy ? 'Saving…' : fromPalisade ? 'Confirm wallet' : 'Add wallet'}
              </Button>
            </>
          )}
          {error && <Alert variant="error">{error}</Alert>}
        </>
      )}
      {!needsWallet && <Button onClick={onDone}>Continue</Button>}
    </Card>
  );
}
