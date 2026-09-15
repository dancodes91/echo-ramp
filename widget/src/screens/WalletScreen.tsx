import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card, Field, PoweredByRipple, StatusBadge, TextInput } from '../components/ui.js';
import { usePalisadeWallet } from '../hooks/usePalisadeWallet.js';
import { isDemoSession, randomXrplAddress } from '../lib/demo-defaults.js';
import { isPalisadeConfigured } from '../lib/palisade.js';
import { resolvePalisadeBranding } from '../lib/palisade-branding.js';
import {
  deriveWalletStepPhase,
  walletStepHint,
  walletStepLabel,
} from '../lib/wallet-step-ui.js';
import { isValidXrplAddress } from '../lib/xrpl.js';
import type { ClientSession } from '../types.js';
import { ActiveAccountBanner } from '../components/ActiveAccount.js';

interface WalletScreenProps {
  api: ApiClient;
  session: ClientSession;
  accountName?: string | null;
  onDone: () => void;
}

export function WalletScreen({ api, session, accountName, onDone }: WalletScreenProps) {
  const demo = isDemoSession(session);
  const palisade = usePalisadeWallet();
  const branding = useMemo(() => resolvePalisadeBranding(), []);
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

  const phase = deriveWalletStepPhase({
    configured: palisade.configured,
    status: palisade.status,
    intent: palisade.intent,
  });
  const phaseBusy = phase === 'creating' || phase === 'connecting';
  const connectedAddress = palisade.wallet?.Address ?? null;
  const connectedAlreadyRegistered = connectedAddress
    ? session.wallets.some((w) => w.address === connectedAddress)
    : false;
  const fromPalisade =
    connectedAddress != null &&
    address.trim() === connectedAddress.trim() &&
    !connectedAlreadyRegistered;
  // Keep passkey UI visible whenever another wallet is still needed — including
  // when the user reconnected the source passkey by mistake.
  const showPalisade = palisade.configured && needsWallet;
  const showManual =
    !palisade.configured ||
    manualRequested ||
    (Boolean(connectedAddress) && !connectedAlreadyRegistered) ||
    phase === 'error';
  const showManualToggle = showPalisade && !showManual && !phaseBusy && !connectedAlreadyRegistered;
  const nextWalletLabel =
    isW2w && session.wallets.length === 0
      ? 'source'
      : isW2w && session.wallets.length === 1
        ? 'destination'
        : null;

  const registerAddress = useCallback(
    async (value: string) => {
      setError(null);
      const trimmed = value.trim();
      if (!isValidXrplAddress(trimmed)) {
        setError('Enter a valid XRPL address (starts with r).');
        return;
      }
      if (session.wallets.some((w) => w.address === trimmed)) {
        setError(
          isW2w
            ? 'That address is already registered. Destination must be a different wallet (use a second passkey).'
            : 'That wallet is already registered for this session.',
        );
        return;
      }
      setBusy(true);
      try {
        const registeringSource = isW2w && session.wallets.length === 0;
        await api.registerWallet({ address: trimmed, asset: session.source_asset });
        // W2W needs a second Palisade wallet — clear the source session so destination can connect.
        if (registeringSource && palisade.configured) {
          palisade.disconnect();
        }
        setAddress(demo && !palisade.configured ? randomXrplAddress() : '');
        setManualRequested(false);
        await onDone();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to register wallet');
      } finally {
        setBusy(false);
      }
    },
    [api, demo, isW2w, onDone, palisade, session.source_asset, session.wallets],
  );

  // Populate the confirm field when Palisade connects to a *new* address.
  useEffect(() => {
    if (!connectedAddress) {
      return;
    }
    if (!isValidXrplAddress(connectedAddress)) {
      setError('Your wallet returned an address Rheza cannot use yet — v1 supports XRPL only.');
      return;
    }
    if (session.wallets.some((w) => w.address === connectedAddress)) {
      // Same passkey as an already-registered wallet — do not pretfill/confirm it.
      setAddress('');
      setError(
        isW2w && session.wallets.length === 1
          ? 'This passkey is your source wallet. Disconnect, then create or sign in with a different passkey for the destination.'
          : 'This wallet is already registered for this session. Disconnect and use a different wallet.',
      );
      return;
    }
    setAddress(connectedAddress);
    setError(null);
    setManualRequested(false);
  }, [connectedAddress, isW2w, session.wallets]);

  // Clear the confirm field after an intentional disconnect so the next wallet is not prefilled.
  useEffect(() => {
    if (phase === 'disconnected') {
      setAddress('');
    }
  }, [phase]);

  const intro = isW2w
    ? session.wallets.length === 0
      ? 'Add a source XRPL wallet, then a destination. Rheza never holds your keys or funds.'
      : session.wallets.length === 1
        ? 'Now add the destination wallet (a second passkey). Rheza never holds your keys or funds.'
        : 'Both wallets are registered. Rheza never holds your keys or funds.'
    : palisade.configured
      ? 'Create a passkey-secured wallet or sign in, then confirm the address. Rheza never holds your keys or funds.'
      : 'Provide the XRPL wallet you control. You will send or receive RLUSD from this address.';

  const createLabel =
    nextWalletLabel === 'source'
      ? 'Create source wallet'
      : nextWalletLabel === 'destination'
        ? 'Create destination wallet'
        : 'Create wallet';
  const connectLabel =
    nextWalletLabel === 'source'
      ? 'Sign in to source'
      : nextWalletLabel === 'destination'
        ? 'Sign in to destination'
        : 'Sign in';

  return (
    <Card title={isW2w ? 'Register wallets' : 'Your Rheza wallet'}>
      <ActiveAccountBanner name={accountName ?? null} />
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
                <div className="echo-wallet-status">
                  <span className="echo-section__label">Wallet status</span>
                  <StatusBadge status={phase} label={walletStepLabel(phase)} />
                </div>

                {(phase === 'idle' || phase === 'disconnected') && (
                  <div className="echo-btn-stack">
                    {branding.isCreateEnabled && (
                      <Button
                        onClick={() => {
                          setError(null);
                          palisade.connect('create');
                        }}
                        disabled={busy || phaseBusy}
                      >
                        {createLabel}
                      </Button>
                    )}
                    {branding.isConnectEnabled && (
                      <Button
                        variant={branding.isCreateEnabled ? 'secondary' : 'primary'}
                        onClick={() => {
                          setError(null);
                          palisade.connect('connect');
                        }}
                        disabled={busy || phaseBusy}
                      >
                        {connectLabel}
                      </Button>
                    )}
                    {!branding.isCreateEnabled && !branding.isConnectEnabled && (
                      <Button
                        onClick={() => {
                          setError(null);
                          palisade.connect('connect');
                        }}
                        disabled={busy}
                      >
                        Set up your wallet
                      </Button>
                    )}
                  </div>
                )}

                {phaseBusy && (
                  <div className="echo-btn-stack">
                    <Button disabled>
                      {phase === 'creating' ? 'Creating wallet…' : 'Signing in…'}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        palisade.reset();
                      }}
                      disabled={busy}
                    >
                      Cancel
                    </Button>
                  </div>
                )}

                {phase === 'connected' && connectedAddress && connectedAlreadyRegistered && (
                  <div className="echo-stack">
                    <Alert variant="error">
                      Connected passkey matches{' '}
                      <span className="echo-code">{connectedAddress}</span>
                      {nextWalletLabel === 'destination'
                        ? ' (already registered as source). Use a different passkey for destination.'
                        : ' (already registered). Use a different wallet.'}
                    </Alert>
                    <div className="echo-btn-stack">
                      <Button
                        onClick={() => {
                          setError(null);
                          palisade.disconnect();
                          setAddress('');
                          palisade.connect('create');
                        }}
                        disabled={busy}
                      >
                        {nextWalletLabel === 'destination'
                          ? 'Create destination wallet'
                          : 'Create a different wallet'}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setError(null);
                          palisade.disconnect();
                          setAddress('');
                        }}
                        disabled={busy}
                      >
                        Disconnect
                      </Button>
                    </div>
                  </div>
                )}

                {phase === 'connected' && connectedAddress && !connectedAlreadyRegistered && (
                  <div className="echo-stack">
                    <Alert variant="success">
                      Connected · <span className="echo-code">{connectedAddress}</span>
                    </Alert>
                    <div className="echo-btn-stack">
                      <Button
                        variant="secondary"
                        onClick={() => {
                          palisade.disconnect();
                          setAddress('');
                        }}
                        disabled={busy}
                      >
                        Disconnect
                      </Button>
                    </div>
                  </div>
                )}

                {phase === 'error' && (
                  <div className="echo-btn-stack">
                    <Button
                      onClick={() => palisade.connect(palisade.intent ?? 'create')}
                      disabled={busy}
                    >
                      Try again
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        palisade.reset();
                        setManualRequested(true);
                      }}
                      disabled={busy}
                    >
                      Use my own XRPL address
                    </Button>
                  </div>
                )}

                <p className="echo-hint">
                  {connectedAlreadyRegistered && phase === 'connected'
                    ? nextWalletLabel === 'destination'
                      ? 'Source and destination must be different wallets. Create a new passkey, or sign in with another one.'
                      : 'Pick a wallet that is not already registered for this session.'
                    : walletStepHint(phase)}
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
                    if (phaseBusy) {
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
                        : 'Your Rheza wallet is ready — confirm to register it for this session.'}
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
                  {showPalisade && (manualRequested || phase === 'error') && !fromPalisade && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setManualRequested(false);
                        if (phase === 'error') {
                          palisade.reset();
                        }
                      }}
                      disabled={busy || phaseBusy}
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
