import { useCallback, useEffect, useState } from 'react';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card, Field, PoweredByRipple, TextInput } from '../components/ui.js';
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

  // Manual entry is always available as a secondary path. Do not force it open
  // just because the cookie probe failed — passkey connect often still works
  // (we recover the session token from the popup message).
  const showManual =
    !palisade.configured ||
    manualRequested ||
    Boolean(connectedAddress) ||
    (isW2w && session.wallets.length >= 1);
  const showPalisade = palisade.configured && !palisadeRegistered;
  const connecting = palisade.status === 'connecting';
  const fromPalisade = connectedAddress != null && address.trim() === connectedAddress.trim();
  const showManualToggle = showPalisade && !showManual;

  const intro = isW2w
    ? 'Add two XRPL wallets — source and destination. Echo never holds your keys or funds.'
    : palisade.configured
      ? 'Create a passkey-secured wallet, then confirm the address. Echo never holds your keys or funds.'
      : 'Provide the XRPL wallet you control. You will send or receive RLUSD from this address.';

  return (
    <Card title={isW2w ? 'Register wallets' : 'Your Echo wallet'}>
      <div className="echo-stack">
        <p className="echo-lede">{intro}</p>

        {session.wallets.length > 0 && (
          <div className="echo-section">
            <p className="echo-section__label">
              {session.wallets.length === 1 ? 'Registered wallet' : 'Registered wallets'}
            </p>
            <ul className="echo-list echo-list--compact">
              {session.wallets.map((w) => (
                <li key={w.id}>
                  <span className="echo-code">{w.address}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {needsWallet && (
          <div className="echo-stack">
            {showPalisade && (
              <div className="echo-section">
                <div className="echo-btn-stack">
                  <Button onClick={palisade.connect} disabled={busy || connecting}>
                    {connecting
                      ? 'Setting up your wallet…'
                      : connectedAddress
                        ? 'Sign in again'
                        : 'Set up your wallet'}
                  </Button>
                  {connecting && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        palisade.reset();
                      }}
                      disabled={busy}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
                <p className="echo-hint">
                  {connecting
                    ? 'Complete the passkey step in the wallet window, then return here.'
                    : 'Opens a secure window. Approve with your passkey — keys stay on your device.'}
                </p>
                <PoweredByRipple />
                {palisade.error && <Alert variant="error">{palisade.error}</Alert>}
              </div>
            )}

            {showManualToggle && (
              <div className="echo-section echo-section--secondary">
                <div className="echo-divider" role="presentation">
                  <span>or</span>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (connecting) {
                      palisade.reset();
                    }
                    setManualRequested(true);
                  }}
                  disabled={busy}
                >
                  Use my own XRPL address
                </Button>
              </div>
            )}

            {showManual && (
              <div className="echo-section">
                {showPalisade && (
                  <div className="echo-divider" role="presentation">
                    <span>{fromPalisade ? 'confirm address' : 'or enter an address'}</span>
                  </div>
                )}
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
                  <p className="echo-hint">
                    Your Echo wallet is ready — confirm to register it for this session.
                  </p>
                )}
                <div className="echo-btn-stack">
                  <Button
                    onClick={() => void registerAddress(address)}
                    disabled={busy || !address.trim()}
                  >
                    {busy ? 'Saving…' : fromPalisade ? 'Confirm wallet' : 'Add wallet'}
                  </Button>
                  {showPalisade && manualRequested && !fromPalisade && (
                    <Button
                      variant="secondary"
                      onClick={() => setManualRequested(false)}
                      disabled={busy || connecting}
                    >
                      Back to passkey setup
                    </Button>
                  )}
                </div>
              </div>
            )}

            {error && <Alert variant="error">{error}</Alert>}
          </div>
        )}

        {!needsWallet && (
          <div className="echo-section">
            <Button onClick={onDone}>Continue</Button>
          </div>
        )}
      </div>
    </Card>
  );
}
