/**
 * Dev-only harness for validating the Palisade clientId and its allow-listed
 * origins. Served at /palisade-check.html by `npm run dev:widget`; Vite only
 * bundles index.html for production builds, so it never ships.
 *
 * Runs top-level (not in the widget iframe) so a failure here is a clientId or
 * origin problem rather than a cross-site cookie/popup problem.
 */
import { StrictMode, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { Alert, Button, Card, KeyValueList } from '../components/ui.js';
import {
  createPalisadeSdk,
  isPalisadeConfigured,
  type ErrorInfo,
  type Wallet,
} from '../lib/palisade.js';
import '../styles.css';

function maskClientId(value: string | undefined): string {
  if (!value) {
    return 'not set';
  }
  return value.length <= 8 ? value : `${value.slice(0, 4)}…${value.slice(-4)}`;
}

function PalisadeCheck() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [error, setError] = useState<ErrorInfo | { code: string; description: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef(false);

  const configured = isPalisadeConfigured();
  const clientId = import.meta.env.VITE_PALISADE_CLIENT_ID;
  const environment = import.meta.env.VITE_PALISADE_ENVIRONMENT ?? 'SANDBOX (default)';

  const sdk = useMemo(() => (configured ? createPalisadeSdk() : null), [configured]);

  const connect = () => {
    if (!sdk) {
      return;
    }
    setError(null);
    setWallet(null);
    setBusy(true);
    pendingRef.current = true;

    const settle = () => {
      pendingRef.current = false;
      setBusy(false);
    };

    sdk.off('connected');
    sdk.off('error');
    sdk.off('disconnected');

    sdk.on('connected', (connected) => {
      setWallet(connected);
      settle();
    });
    sdk.on('error', (info) => {
      setError(info);
      settle();
    });
    sdk.on('disconnected', settle);

    sdk.connect();

    // window.open returning null (popup blocked) does not raise an SDK error,
    // so surface a hint if nothing has happened shortly after the call.
    window.setTimeout(() => {
      if (pendingRef.current) {
        setError({
          code: 'LOCAL.POPUP',
          description:
            'No response yet. If no Palisade window opened, allow popups for this origin and retry.',
        });
      }
    }, 4000);
  };

  return (
    <div className="echo-shell">
      <header className="echo-header">
        <div className="echo-brand">
          <span className="echo-brand__dot" aria-hidden />
          echo ramp
        </div>
        <p className="echo-step">dev harness</p>
        <h1>Palisade clientId check</h1>
        <p>Not part of the product flow. Use this to prove the clientId works on this origin.</p>
      </header>

      <Card title="Environment">
        <KeyValueList
          rows={[
            { label: 'Page origin', value: <span className="echo-code">{window.location.origin}</span> },
            { label: 'clientId', value: <span className="echo-code">{maskClientId(clientId)}</span> },
            { label: 'Environment', value: <span className="echo-code">{environment}</span> },
          ]}
        />
        {!configured && (
          <Alert variant="error">
            VITE_PALISADE_CLIENT_ID is not set. Add it to widget/.env and restart the dev server.
          </Alert>
        )}
      </Card>

      <Card title="Connect">
        <Alert variant="info">
          Palisade opens its own popup window for the passkey step. The origin above must be
          allow-listed against this clientId.
        </Alert>
        <Button onClick={connect} disabled={!configured || busy}>
          {busy ? 'Waiting for Palisade…' : 'Create or connect wallet'}
        </Button>

        {wallet && (
          <>
            <Alert variant="success">Connected. The clientId and origin are accepted.</Alert>
            <KeyValueList
              rows={[
                { label: 'Address', value: <span className="echo-code">{wallet.Address}</span> },
                { label: 'Wallet ID', value: <span className="echo-code">{wallet.ID}</span> },
                { label: 'Status', value: <span className="echo-code">{wallet.Status}</span> },
                { label: 'Public key', value: <span className="echo-code">{wallet.PublicKey}</span> },
              ]}
            />
          </>
        )}

        {error && (
          <>
            <Alert variant="error">
              <strong>{error.code}</strong> — {error.description}
            </Alert>
            {(error.code === 'PAL.ERROR.006' || error.code === 'PAL.ERROR.007') && (
              <p className="echo-muted">
                Palisade rejected this site. Ask Ripple to allow-list {window.location.origin} for
                this clientId, and confirm the environment (SANDBOX vs DEVELOPMENT) matches.
              </p>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <PalisadeCheck />
    </StrictMode>,
  );
}
