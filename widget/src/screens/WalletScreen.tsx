import { useCallback, useEffect, useState } from 'react';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card, Field, PoweredByRipple, TextInput } from '../components/ui.js';
import { usePalisadeWallet } from '../hooks/usePalisadeWallet.js';
import { isDemoSession, randomXrplAddress } from '../lib/demo-defaults.js';
import { isPalisadeConfigured } from '../lib/palisade.js';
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
  // Prefer Palisade when configured — do not prefill a random classic address that cannot sign.
  // Stub-only demos (no Palisade clientId) still get a random address for paste-hash flows.
  const [address, setAddress] = useState(
    demo && !isPalisadeConfigured() ? randomXrplAddress() : '',
  );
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
        const registeringSource = isW2w && session.wallets.length === 0;
        await api.registerWallet({ address: trimmed, asset: session.source_asset });
        // W2W needs a second Palisade wallet — clear the source session so destination can connect.
        if (registeringSource && palisade.configured) {
          palisade.reset();
        }
        // W2W needs a second wallet — offer a fresh demo address only when Palisade is off.
        setAddress(demo && !palisade.configured ? randomXrplAddress() : '');
        setManualRequested(false);
        await onDone();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to register wallet');
      } finally {
        setBusy(false);
      }
    },
    [api, demo, isW2w, onDone, palisade, session.source_asset, session.wallets.length],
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
    !palisade.configured || manualRequested || Boolean(connectedAddress);
  const showPalisade = palisade.configured && !palisadeRegistered;
  const connecting = palisade.status === 'connecting';
  const fromPalisade = connectedAddress != null && address.trim() === connectedAddress.trim();
  const showManualToggle = showPalisade && !showManual;
  const nextWalletLabel =
    isW2w && session.wallets.length === 0
      ? 'source'
      : isW2w && session.wallets.length === 1
        ? 'destination'
        : null;

  const intro = isW2w
    ? session.wallets.length === 0
      ? 'Add a source XRPL wallet, then a destination. Echo never holds your keys or funds.'
      : session.wallets.length === 1
        ? 'Now add the destination wallet (a second passkey). Echo never holds your keys or funds.'
        : 'Both wallets are registered. Echo never holds your keys or funds.'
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
              {session.wallets.map((w, index) => (
                <li key={w.id}>
                  {isW2w && (
                    <span className="echo-muted">
                      {index === 0 ? 'Source' : 'Destination'} ·{' '}
                    </span>
                  )}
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
                        : nextWalletLabel === 'source'
                          ? 'Set up source wallet'
                          : nextWalletLabel === 'destination'
                            ? 'Set up destination wallet'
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
                    {nextWalletLabel === 'destination'
                      ? 'Destination wallet is ready — confirm to register it for this session.'
                      : nextWalletLabel === 'source'
                        ? 'Source wallet is ready — confirm to register it for this session.'
                        : 'Your Echo wallet is ready — confirm to register it for this session.'}
                  </p>
                )}
                <div className="echo-btn-stack">
                  <Button
                    onClick={() => void registerAddress(address)}
                    disabled={busy || !address.trim()}
                  >
                    {busy
                      ? 'Saving…'
                      : fromPalisade
                        ? nextWalletLabel === 'destination'
                          ? 'Confirm destination'
                          : nextWalletLabel === 'source'
                            ? 'Confirm source'
                            : 'Confirm wallet'
                        : nextWalletLabel === 'destination'
                          ? 'Add destination'
                          : 'Add wallet'}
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
