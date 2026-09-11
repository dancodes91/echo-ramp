import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ApiClient } from './api/client.js';
import { emitWidgetEvent } from './bridge/post-message.js';
import { AutoResize } from './components/AutoResize.js';
import { AccountSwitcher } from './components/AccountSwitcher.js';
import { PoweredByRipple, StatusBadge, Stepper } from './components/ui.js';
import { BankLinkScreen } from './screens/BankLinkScreen.js';
import { ComplianceWaitScreen } from './screens/ComplianceWaitScreen.js';
import { CompletedScreen, FailedScreen } from './screens/TerminalScreens.js';
import { KycScreen } from './screens/KycScreen.js';
import { OffRampOrderScreen } from './screens/OffRampOrderScreen.js';
import { OnRampOrderScreen } from './screens/OnRampOrderScreen.js';
import { QuoteScreen } from './screens/QuoteScreen.js';
import { TransferScreen } from './screens/TransferScreen.js';
import { WalletScreen } from './screens/WalletScreen.js';
import { useAccounts } from './hooks/useAccounts.js';
import { useSessionPoll } from './hooks/useSessionPoll.js';
import { resolveStep, stepLabel } from './router/stepRouter.js';
import type { ClientSession, QuoteResponse, WidgetStep } from './types.js';
import { formatAmount } from './lib/format.js';
import { activeQuoteToResponse } from './lib/mappers.js';
import { stepperCurrentId, stepperForSession } from './lib/stepper.js';
import { activeAccountLabel } from './lib/account-switcher.js';

export function PalisadeApp({ api, session: initial }: { api: ApiClient; session: ClientSession }) {
  const [kycToken, setKycToken] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [stepOverride, setStepOverride] = useState<WidgetStep | null>(null);
  const { session: polled, refresh } = useSessionPoll(api, true);
  const { accounts, refresh: refreshAccounts } = useAccounts(api);
  const session = polled ?? initial;

  const step = useMemo(() => {
    const resolved = resolveStep(session);
    if (resolved === 'completed' || resolved === 'failed') {
      return resolved;
    }
    return stepOverride ?? resolved;
  }, [session, stepOverride]);

  const lastEmittedRef = useRef<string | null>(null);

  useEffect(() => {
    const signature = `${step}:${session.state}`;
    if (lastEmittedRef.current !== signature) {
      lastEmittedRef.current = signature;
      emitWidgetEvent({
        type: 'step_changed',
        sessionId: session.session_id,
        step,
        state: session.state,
      });
      if (session.state === 'completed') {
        emitWidgetEvent({ type: 'completed', sessionId: session.session_id });
      }
      if (session.state === 'failed') {
        emitWidgetEvent({ type: 'failed', sessionId: session.session_id });
      }
    }
    if (session.active_quote) {
      setQuote(activeQuoteToResponse(session.active_quote));
    }
    if (session.active_order && session.required_actions.includes('order')) {
      setStepOverride(session.direction === 'on_ramp' ? 'order_on_ramp' : 'order_off_ramp');
    }
  }, [session, step]);

  useEffect(() => {
    if (step === 'kyc' && !kycToken) {
      void api.initiateKyc('basic').then((result) => {
        setKycToken(result.external_token);
      });
    }
  }, [api, step, kycToken]);

  const onRefresh = useCallback(async () => {
    await refresh();
    await refreshAccounts();
    setStepOverride(null);
  }, [refresh, refreshAccounts]);

  const onSwitchAccount = useCallback(
    async (accountId: string) => {
      try {
        await api.switchAccount(accountId);
        await onRefresh();
      } catch (err) {
        emitWidgetEvent({
          type: 'error',
          message: err instanceof Error ? err.message : 'Unable to switch account',
        });
      }
    },
    [api, onRefresh],
  );

  const directionLabel =
    session.direction === 'on_ramp'
      ? 'On-ramp'
      : session.direction === 'off_ramp'
        ? 'Off-ramp'
        : 'Wallet transfer';

  const steps = stepperForSession(session);
  const currentStepId = stepperCurrentId(session, step);
  const accountName = activeAccountLabel(session, accounts);
  const activeAccountId = session.account?.id ?? session.account_id ?? null;

  return (
    <AutoResize>
      <div className="echo-shell">
        <header className="echo-header">
          <div className="echo-brand-row">
            <div className="echo-brand">
              <span className="echo-brand__dot" aria-hidden />
              echo ramp
            </div>
            <PoweredByRipple compact />
          </div>
          <p className="echo-step">{stepLabel(step)}</p>
          <h1>
            {directionLabel}: {session.source_asset} → {session.target_asset}
          </h1>
          {session.amount && (
            <p>
              {formatAmount(session.amount)} {session.currency} · <StatusBadge status={session.state} />
            </p>
          )}
          <AccountSwitcher
            accounts={accounts}
            activeAccountId={activeAccountId}
            onSwitch={(id) => void onSwitchAccount(id)}
          />
        </header>

        <Stepper steps={steps} currentId={currentStepId} />

        {step === 'kyc' && kycToken && (
          <KycScreen api={api} accessToken={kycToken} onComplete={() => void onRefresh()} />
        )}
        {step === 'compliance_wait' && <ComplianceWaitScreen session={session} />}
        {step === 'bank_link' && (
          <BankLinkScreen api={api} accountName={accountName} onDone={() => void onRefresh()} />
        )}
        {step === 'wallet' && (
          <WalletScreen api={api} session={session} accountName={accountName} onDone={() => void onRefresh()} />
        )}
        {step === 'quote' && (
          <QuoteScreen
            api={api}
            session={session}
            accountName={accountName}
            onQuoteReady={(q) => {
              setQuote(q);
              setStepOverride(session.direction === 'off_ramp' ? 'order_off_ramp' : 'order_on_ramp');
            }}
          />
        )}
        {step === 'order_off_ramp' && (
          <OffRampOrderScreen api={api} session={session} quote={quote} onRefresh={onRefresh} />
        )}
        {step === 'order_on_ramp' && (
          <OnRampOrderScreen api={api} session={session} quote={quote} onRefresh={onRefresh} />
        )}
        {step === 'transfer' && (
          <TransferScreen api={api} session={session} accounts={accounts} onRefresh={onRefresh} />
        )}
        {step === 'completed' && <CompletedScreen />}
        {step === 'failed' && <FailedScreen />}
      </div>
    </AutoResize>
  );
}
