import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiClient } from '../../api/client.js';
import type { RailOption, RailOrder, SettlementDestination } from '../../api/rails-types.js';
import { emitWidgetEvent } from '../../bridge/post-message.js';
import { Alert, Button, Card, Stepper } from '../../components/ui.js';
import { sessionDirectionToRail } from '../../lib/journey.js';
import { isPrivyConfigured } from '../../lib/privy/env.js';
import { useEchoPrivyWallet } from '../../lib/privy/useEchoPrivyWallet.js';
import { settlementEventDetail } from '../../lib/settlement.js';
import type { InitMessage, RailsStep } from '../../types.js';
import { AveniaScreen } from './AveniaScreen.js';
import { ForwardHopCard } from './ForwardHopCard.js';
import { HoneycoinScreen } from './HoneycoinScreen.js';
import { OnMetaScreen } from './OnMetaScreen.js';
import { PrivyFundingScreen } from './PrivyFundingScreen.js';
import { RailPickerScreen } from './RailPickerScreen.js';
import { SettlementBanner } from './SettlementBanner.js';

export function RailsApp({
  api,
  init,
  accountId,
  sessionId,
}: {
  api: ApiClient;
  init: InitMessage;
  accountId: string;
  sessionId?: string;
}) {
  const authMode = init.authMode ?? 'session';
  const direction = sessionDirectionToRail(init.direction);
  const [rail, setRail] = useState<RailOption | null>(null);
  const [walletLinked, setWalletLinked] = useState(!isPrivyConfigured());
  const [settlement, setSettlement] = useState<SettlementDestination | null>(null);
  const [privyAddress, setPrivyAddress] = useState<string | null>(null);
  const [forwardOrder, setForwardOrder] = useState<{ amount: string; confirmed: boolean } | null>(null);
  const handleOrder = useCallback((order: RailOrder) => {
    setForwardOrder({
      amount: order.crypto_amount,
      confirmed: order.status === 'confirmed',
    });
  }, []);
  const step: RailsStep = rail ? 'pay' : walletLinked ? 'rail' : 'wallet';

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let next = await api.getSettlementDestination(accountId);
        if (
          authMode === 'privy' &&
          init.settlement?.destinationAddress &&
          next.source === 'none'
        ) {
          next = await api.bindSettlementDestination(accountId, {
            on_ramp_mode: init.settlement.onRampMode ?? 'straight_through',
            destination_address: init.settlement.destinationAddress,
            destination_memo: init.settlement.destinationMemo ?? null,
          });
        }
        const wallets = await api.listAccountWallets(accountId);
        const privy = wallets.wallets.find((wallet) => wallet.address.startsWith('0x'));
        if (cancelled) {
          return;
        }
        setSettlement(next);
        setPrivyAddress(privy?.address ?? null);
        emitWidgetEvent({
          type: 'ready',
          sessionId,
          detail: { settlement: settlementEventDetail(next) },
        });
      } catch {
        if (!cancelled) {
          emitWidgetEvent({ type: 'ready', sessionId });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, accountId, authMode, init.settlement, sessionId]);

  useEffect(() => {
    emitWidgetEvent({
      type: 'step_changed',
      sessionId,
      step: rail ? 'rail_pay' : walletLinked ? 'rail_picker' : 'privy_login',
      detail: { provider: rail?.provider },
    });
  }, [rail, sessionId, walletLinked]);

  return (
    <>
      <Stepper
        steps={[
          { id: 'wallet', label: 'Wallet' },
          { id: 'rail', label: 'Rail' },
          { id: 'pay', label: 'Pay' },
          { id: 'done', label: 'Done' },
        ]}
        currentId={step}
      />
      {rail?.provider === 'privy' ? (
        <Alert variant="info">
          Privy Bridge and card still credit your Privy wallet. Honeycoin, Avenia, and OnMeta can
          land USDC on the host exchange address.
        </Alert>
      ) : (
        <SettlementBanner direction={direction} settlement={settlement} privyAddress={privyAddress} />
      )}
      {isPrivyConfigured() ? (
        <PrivyBindCard
          api={api}
          accountId={accountId}
          authMode={authMode}
          onLinked={() => setWalletLinked(true)}
        />
      ) : (
        <Alert variant="info">Wallet signing needs VITE_PRIVY_APP_ID on the widget origin.</Alert>
      )}
      {!walletLinked ? (
        <Alert variant="info">Connect Privy to pick a rail. Pending KYC on one rail does not disable another.</Alert>
      ) : !rail ? (
        <RailPickerScreen
          api={api}
          accountId={accountId}
          direction={direction}
          initialAmount={init.amount}
          initialCurrency={init.currency}
          onChoose={setRail}
        />
      ) : (
        <div>
          <p>
            <Button
              variant="secondary"
              onClick={() => {
                setRail(null);
                setForwardOrder(null);
              }}
            >
              Choose a different rail
            </Button>
          </p>
          {rail.provider === 'privy' ? (
            <PrivyFundingScreen api={api} accountId={accountId} direction={direction} />
          ) : null}
          {rail.provider === 'honeycoin' ? (
            <HoneycoinScreen
              api={api}
              accountId={accountId}
              direction={direction}
              settlementDetail={settlementEventDetail(settlement)}
              onOrder={handleOrder}
            />
          ) : null}
          {rail.provider === 'avenia' ? (
            <AveniaScreen
              api={api}
              accountId={accountId}
              direction={direction}
              settlementDetail={settlementEventDetail(settlement)}
              onOrder={handleOrder}
            />
          ) : null}
          {rail.provider === 'onmeta' ? (
            <OnMetaScreen
              api={api}
              accountId={accountId}
              direction={direction}
              settlementDetail={settlementEventDetail(settlement)}
              onOrder={handleOrder}
            />
          ) : null}
          {direction === 'onramp' &&
          settlement?.on_ramp_mode === 'privy_then_forward' &&
          settlement.destination_address &&
          forwardOrder?.confirmed ? (
            <ForwardHopCard
              destinationAddress={settlement.destination_address}
              amount={forwardOrder.amount}
              enabled
            />
          ) : null}
        </div>
      )}
    </>
  );
}

function PrivyBindCard({
  api,
  accountId,
  authMode,
  onLinked,
}: {
  api: ApiClient;
  accountId: string;
  authMode: 'session' | 'privy';
  onLinked: () => void;
}) {
  const privy = useEchoPrivyWallet();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);
  const attempted = useRef(false);

  const connect = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      if (!privy.authenticated) {
        privy.login();
        return;
      }
      const privyToken = await privy.getAccessToken();
      if (!privyToken) {
        throw new Error('Privy did not return an access token.');
      }
      if (authMode === 'session') {
        await api.linkSessionPrivy(privyToken);
      }
      await api.synchronizePrivyWallet(accountId);
      setLinked(true);
      onLinked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not link wallet');
    } finally {
      setBusy(false);
    }
  }, [api, accountId, authMode, onLinked, privy]);

  useEffect(() => {
    if (privy.authenticated && !linked && !busy && !attempted.current) {
      attempted.current = true;
      void connect();
    }
  }, [privy.authenticated, linked, busy, connect]);

  if (!privy.ready) {
    return (
      <Card title="Wallet">
        <p className="echo-muted">Loading Privy…</p>
      </Card>
    );
  }

  return (
    <Card title="Wallet">
      {privy.authenticated && linked ? (
        <Alert variant="success">Privy wallet linked. Address {privy.address ?? 'syncing…'}</Alert>
      ) : (
        <>
          <p className="echo-muted">
            {authMode === 'session'
              ? 'Sign in with Privy to bind this embed to your Rheza session user. This does not create a separate platform account.'
              : 'Sign in with Privy to continue.'}
          </p>
          <Button onClick={() => void connect()} disabled={busy}>
            {privy.authenticated ? 'Link wallet' : 'Sign in with Privy'}
          </Button>
        </>
      )}
      {error ? <Alert variant="error">{error}</Alert> : null}
    </Card>
  );
}

export function RailsLoginGate({
  apiBaseUrl,
  onReady,
}: {
  apiBaseUrl: string;
  onReady: (input: { token: string; accountId: string }) => void;
}) {
  const privy = useEchoPrivyWallet();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const attempted = useRef(false);
  const apiRef = useRef(
    new ApiClient({
      baseUrl: apiBaseUrl,
      getToken: () => null,
    }),
  );

  const signIn = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      if (!privy.authenticated) {
        privy.login();
        return;
      }
      const privyToken = await privy.getAccessToken();
      if (!privyToken) {
        throw new Error('Privy did not return an access token.');
      }
      const session = await apiRef.current.exchangePrivyLogin(privyToken);
      onReady({ token: session.token, accountId: session.active_account_id });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  }, [onReady, privy]);

  useEffect(() => {
    if (privy.authenticated && !busy && !attempted.current) {
      attempted.current = true;
      void signIn();
    }
  }, [privy.authenticated, busy, signIn]);

  return (
    <Card title="Sign in">
      <p className="echo-muted">This embed uses Privy login. Rheza maps your DID to an internal user id.</p>
      <Button onClick={() => void signIn()} disabled={busy || !privy.ready}>
        Continue with Privy
      </Button>
      {error ? <Alert variant="error">{error}</Alert> : null}
    </Card>
  );
}
