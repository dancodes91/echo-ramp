'use client';

import Script from 'next/script';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CreateSessionCard } from './CreateSessionCard';
import { DemoJourney } from './DemoJourney';
import { InfoRail } from './InfoRail';
import { SimulationControls } from './SimulationControls';
import { WidgetStage } from './WidgetStage';
import { Topbar } from '@/components/Topbar';
import { API_BASE, POLL_MS, WIDGET_BASE } from '@/lib/config';
import { deriveDemoJourney, nextStepHint } from '@/lib/consoleLogic';
import { createDevSession, fetchDebug, simulateAction } from '@/lib/devApi';
import type {
  DebugSnapshot,
  MountHandle,
  SdkEventEntry,
  SessionDirection,
  SimAction,
} from '@/lib/types';

export function RampConsole() {
  const [direction, setDirection] = useState<SessionDirection>('off_ramp');
  const [amount, setAmount] = useState('1000.00');
  const [currency, setCurrency] = useState('USD');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [clientToken, setClientToken] = useState<string | null>(null);
  const [debug, setDebug] = useState<DebugSnapshot | null>(null);
  const [sdkEvents, setSdkEvents] = useState<SdkEventEntry[]>([]);
  const [lastPayload, setLastPayload] = useState<unknown>(null);
  const [lastBroadcastHash, setLastBroadcastHash] = useState<string | null>(null);
  const [lastBroadcastTransferId, setLastBroadcastTransferId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busyAction, setBusyAction] = useState<SimAction | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [palisadeDemo, setPalisadeDemo] = useState(false);

  const mountHandleRef = useRef<MountHandle | null>(null);
  const debugRef = useRef<DebugSnapshot | null>(null);

  useEffect(() => {
    debugRef.current = debug;
  }, [debug]);

  const destroyMount = useCallback(() => {
    if (mountHandleRef.current) {
      try {
        mountHandleRef.current.destroy();
      } catch {
        // ignore
      }
      mountHandleRef.current = null;
    }
  }, []);

  useEffect(() => () => destroyMount(), [destroyMount]);

  const pushSdkEvent = useCallback((event: { type: string; [key: string]: unknown }) => {
    setSdkEvents((prev) =>
      [
        {
          at: new Date().toISOString(),
          source: 'sdk' as const,
          title: event.type,
          detail: event,
        },
        ...prev,
      ].slice(0, 40),
    );
  }, []);

  const mountWidget = useCallback(
    (token: string) => {
      destroyMount();
      if (!window.EchoRamp?.mount) {
        throw new Error(
          'EchoRamp SDK not loaded. Run `npm run dashboard` so public/sdk/echo-ramp.js is present.',
        );
      }
      const host = document.getElementById('echo-ramp');
      if (host) {
        host.innerHTML = '';
      }
      mountHandleRef.current = window.EchoRamp.mount('#echo-ramp', {
        clientToken: token,
        environment: 'sandbox',
        apiBaseUrl: API_BASE,
        widgetBaseUrl: WIDGET_BASE,
        direction,
        amount,
        currency,
        onEvent: (event) => pushSdkEvent(event),
      });
    },
    [destroyMount, pushSdkEvent, direction, amount, currency],
  );

  const refreshDebug = useCallback(async (id: string) => {
    const snapshot = await fetchDebug(id);
    setDebug(snapshot);
    setError(null);
    return snapshot;
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    const timer = setInterval(() => {
      void refreshDebug(sessionId).catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [sessionId, refreshDebug]);

  const onCreate = async () => {
    setError(null);
    setCreating(true);
    try {
      if (!sdkReady && !window.EchoRamp?.mount) {
        throw new Error('EchoRamp SDK is still loading — try again in a moment.');
      }
      const created = await createDevSession({
        direction,
        amount: amount.trim() || '1000.00',
        currency: (currency.trim() || 'USD').toUpperCase(),
        ...(palisadeDemo
          ? {}
          : direction === 'on_ramp'
            ? { source_asset: 'USD', target_asset: 'USDC' }
            : direction === 'wallet_to_wallet'
              ? { source_asset: 'USDC', target_asset: 'USDC' }
              : { source_asset: 'USDC', target_asset: 'USD' }),
      });
      setSessionId(created.session_id);
      setClientToken(created.client_token);
      setLastPayload({ created_session: created });
      setLastBroadcastHash(null);
      setLastBroadcastTransferId(null);
      setSdkEvents([]);
      mountWidget(created.client_token);
      await refreshDebug(created.session_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const onSimulate = async (action: SimAction) => {
    if (!sessionId) return;
    setBusyAction(action);
    setError(null);
    try {
      const result = await simulateAction(sessionId, action);
      setLastPayload(result);
      if (action === 'xrpl-broadcast' && result?.result?.tx_hash) {
        setLastBroadcastHash(result.result.tx_hash);
        setLastBroadcastTransferId(debugRef.current?.transfer?.id ?? null);
      }
      await refreshDebug(sessionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const hint = useMemo(
    () =>
      nextStepHint(debug, {
        lastBroadcastHash,
        lastBroadcastTransferId,
      }),
    [debug, lastBroadcastHash, lastBroadcastTransferId],
  );

  const journey = useMemo(
    () =>
      deriveDemoJourney({
        hasSession: Boolean(sessionId),
        debug,
        hint,
      }),
    [sessionId, debug, hint],
  );

  return (
    <>
      <Script
        src="/sdk/echo-ramp.js"
        strategy="afterInteractive"
        onLoad={() => setSdkReady(true)}
        onError={() =>
          setError(
            'Failed to load EchoRamp SDK. Run `npm run dashboard:prepare` (or `npm run dashboard`).',
          )
        }
      />
      <main className="main">
        <Topbar
          title="Echo Ramp demo console"
          subtitle="Integrator embed preview. Rails sessions are USDC; Palisade XRPL is optional."
        />
        <DemoJourney steps={journey} />
        {error ? <div className="error-banner">{error}</div> : null}
        <CreateSessionCard
          direction={direction}
          amount={amount}
          currency={currency}
          busy={creating}
          palisadeDemo={palisadeDemo}
          onDirectionChange={setDirection}
          onAmountChange={setAmount}
          onCurrencyChange={setCurrency}
          onPalisadeDemoChange={setPalisadeDemo}
          onCreate={() => void onCreate()}
        />
        <div className="console-grid">
          <WidgetStage hasSession={Boolean(sessionId)} />
          <SimulationControls
            direction={direction}
            debug={debug}
            lastPayload={lastPayload}
            lastBroadcastHash={lastBroadcastHash}
            lastBroadcastTransferId={lastBroadcastTransferId}
            sessionId={sessionId}
            clientToken={clientToken}
            busyAction={busyAction}
            onSimulate={(action) => void onSimulate(action)}
          />
          <InfoRail debug={debug} sdkEvents={sdkEvents} />
        </div>
      </main>
    </>
  );
}
