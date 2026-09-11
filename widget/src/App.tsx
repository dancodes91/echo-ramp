import { useEffect, useMemo, useState } from 'react';

import { ApiClient } from './api/client.js';
import { applyTheme, emitWidgetEvent, listenForSdkInit } from './bridge/post-message.js';
import { AutoResize } from './components/AutoResize.js';
import { PalisadeWalletProvider } from './hooks/usePalisadeWallet.js';
import { useSessionPoll } from './hooks/useSessionPoll.js';
import { isPalisadeLegacySession } from './lib/journey.js';
import { EchoPrivyProviders } from './lib/privy/PrivyProviders.js';
import { PalisadeApp } from './PalisadeApp.js';
import { ErrorScreen, LoadingScreen } from './screens/TerminalScreens.js';
import { RailsApp, RailsLoginGate } from './screens/rails/RailsApp.js';
import type { InitMessage } from './types.js';

export function App() {
  return (
    <EchoPrivyProviders>
      <Bootstrap />
    </EchoPrivyProviders>
  );
}

function Bootstrap() {
  const [init, setInit] = useState<InitMessage | null>(null);

  useEffect(() => {
    return listenForSdkInit((message) => {
      applyTheme(message.theme);
      setInit(message);
    });
  }, []);

  if (!init) {
    return (
      <AutoResize>
        <div className="echo-shell">
          <LoadingScreen />
        </div>
      </AutoResize>
    );
  }

  const authMode = init.authMode ?? 'session';
  if (authMode === 'privy') {
    return <PrivyFirstShell init={init} />;
  }

  return <SessionShell init={init} />;
}

function SessionShell({ init }: { init: InitMessage }) {
  const [token] = useState(init.clientToken ?? null);
  const api = useMemo(() => {
    if (!token) {
      return null;
    }
    return new ApiClient({
      baseUrl: init.apiBaseUrl,
      getToken: () => token,
    });
  }, [init.apiBaseUrl, token]);

  const { session, error, loading } = useSessionPoll(api, Boolean(api));

  if (!token || !api) {
    return (
      <AutoResize>
        <div className="echo-shell">
          <ErrorScreen message="Session token missing. Remount with clientToken." />
        </div>
      </AutoResize>
    );
  }

  if (error === 'session_expired') {
    emitWidgetEvent({ type: 'session_expired' });
    return (
      <AutoResize>
        <div className="echo-shell">
          <ErrorScreen message="Session expired. Please reopen the widget from your app." />
        </div>
      </AutoResize>
    );
  }

  if (loading && !session) {
    return (
      <AutoResize>
        <div className="echo-shell">
          <LoadingScreen />
        </div>
      </AutoResize>
    );
  }

  if (!session) {
    return (
      <AutoResize>
        <div className="echo-shell">
          <ErrorScreen message={error ?? 'Unable to load session'} />
        </div>
      </AutoResize>
    );
  }

  if (isPalisadeLegacySession(session)) {
    return (
      <PalisadeWalletProvider>
        <PalisadeApp api={api} session={session} />
      </PalisadeWalletProvider>
    );
  }

  const accountId = session.account?.id ?? session.account_id;
  if (!accountId) {
    return (
      <AutoResize>
        <div className="echo-shell">
          <ErrorScreen message="This session has no account to move money on." />
        </div>
      </AutoResize>
    );
  }

  return (
    <AutoResize>
      <div className="echo-shell">
        <header className="echo-header">
          <div className="echo-brand-row">
            <div className="echo-brand">
              <span className="echo-brand__dot" aria-hidden />
              echo ramp
            </div>
          </div>
          <p className="echo-step">Add money / cash out</p>
          <h1>
            {session.direction === 'off_ramp' ? 'Cash out' : 'Add money'} · USDC
          </h1>
        </header>
        <RailsApp api={api} init={init} accountId={accountId} sessionId={session.session_id} />
      </div>
    </AutoResize>
  );
}

function PrivyFirstShell({ init }: { init: InitMessage }) {
  const [token, setToken] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);

  const api = useMemo(() => {
    if (!token) {
      return null;
    }
    return new ApiClient({
      baseUrl: init.apiBaseUrl,
      getToken: () => token,
    });
  }, [init.apiBaseUrl, token]);

  if (!token || !accountId || !api) {
    return (
      <AutoResize>
        <div className="echo-shell">
          <header className="echo-header">
            <div className="echo-brand">
              <span className="echo-brand__dot" aria-hidden />
              echo ramp
            </div>
          </header>
          <RailsLoginGate
            apiBaseUrl={init.apiBaseUrl}
            onReady={(next) => {
              setToken(next.token);
              setAccountId(next.accountId);
            }}
          />
        </div>
      </AutoResize>
    );
  }

  return (
    <AutoResize>
      <div className="echo-shell">
        <header className="echo-header">
          <div className="echo-brand-row">
            <div className="echo-brand">
              <span className="echo-brand__dot" aria-hidden />
              echo ramp
            </div>
          </div>
          <p className="echo-step">Add money / cash out</p>
          <h1>USDC on Base</h1>
        </header>
        <RailsApp api={api} init={{ ...init, authMode: 'privy' }} accountId={accountId} />
      </div>
    </AutoResize>
  );
}
