'use client';

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { canPersistCookie } from './browser-capabilities';
import { palisadePublicEnv } from './env';
import {
  createPalisadeSdk,
  isPalisadeConfigured,
  type ErrorInfo,
  type PalisadeIdentitySDK,
  type TransactionApprovedData,
  type TransactionFailedData,
  type Wallet,
} from './sdk';
import {
  clearPalisadeAuthSession,
  ensurePalisadeAuthCookieForSdk,
  installPalisadeTokenCapture,
  readStoredPalisadeToken,
  recoverPalisadeWallet,
  syncPalisadeSdkSession,
} from './session';
import type { PalisadeConnectIntent } from './wallet-step-ui';

export type PalisadeStatus =
  | 'unconfigured'
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'submitting'
  | 'error'
  | 'disconnected';

export type { PalisadeConnectIntent };

/** Only surface an error if the popup never completes — not while the user is in it. */
const POPUP_TIMEOUT_MS = 120_000;
/** Approve popup can sit open; fail clearly if Palisade never responds. */
const SUBMIT_TIMEOUT_MS = 120_000;

const POPUP_BLOCKED_MESSAGE =
  'The wallet window was blocked. Allow pop-ups for this page (and for the embedded widget), then try again.';

const POPUP_TIMEOUT_MESSAGE =
  'No response from the wallet window. Allow pop-ups for this page, complete the passkey step if a window opened, or use your own XRPL address instead.';

const SUBMIT_TIMEOUT_MESSAGE =
  'No response from the approval window. Allow pop-ups, complete the passkey prompt, or reconnect the source wallet and try again.';

const SUBMIT_AUTH_MESSAGE =
  'Wallet session expired before approval. Reconnect the matching passkey, then try again.';

/**
 * User-facing copy for the SDK error codes we can act on. Anything else falls
 * back to the SDK's own description.
 */
export function palisadeErrorMessage(error: { code: string; description?: string }): string {
  switch (error.code) {
    case 'PAL.ERROR.003':
      return 'This browser cannot create a passkey wallet. Try a recent version of Chrome, Edge, or Safari.';
    case 'PAL.ERROR.006':
    case 'PAL.ERROR.007':
      return 'The wallet provider did not authorise this site. Please contact support.';
    case 'PAL.ERROR.008':
    case 'PAL.ERROR.012':
    case 'PAL.ERROR.103':
      return 'Wallet signed in, but details could not be loaded. Sign in again, or use your own XRPL address.';
    case 'PAL.ERROR.010':
      return 'The passkey could not be created. Try again, or use a different device.';
    case 'PAL.ERROR.101':
    case 'PAL.ERROR.102':
    case 'PAL.ERROR.106':
      return 'Your wallet session expired. Connect again to continue.';
    case 'PAL.ERROR.104':
    case 'PAL.ERROR.105':
    case 'PAL.ERROR.107':
    case 'PAL.ERROR.109':
      return error.description || 'The wallet could not approve this transaction. Try again.';
    case 'PAL.ERROR.022':
      return (
        'The ledger rejected this payment. On testnet the XRP faucet does not mint RLUSD — ' +
        'fund the source wallet at https://tryrlusd.com/ after the trust line is set, then retry.'
      );
    default:
      return error.description || 'Could not connect your wallet. Please try again.';
  }
}

interface PalisadeState {
  status: PalisadeStatus;
  wallet: Wallet | null;
  error: string | null;
  intent: PalisadeConnectIntent | null;
}

export interface PalisadeWalletApi {
  configured: boolean;
  cookiesBlocked: boolean;
  status: PalisadeStatus;
  wallet: Wallet | null;
  error: string | null;
  /** Last user intent — drives create vs sign-in UX while the popup is open. */
  intent: PalisadeConnectIntent | null;
  connect: (intent?: PalisadeConnectIntent) => void;
  /** Clear local session and ask the SDK to disconnect when available. */
  disconnect: () => void;
  reset: () => void;
  /**
   * Prefer submitTransaction — Palisade signs with the passkey and broadcasts.
   * Must share the same listener owner as connect (SDK off() is global).
   */
  submitEncodedTransaction: (encodedTransaction: string) => Promise<TransactionApprovedData>;
}

const PalisadeWalletContext = createContext<PalisadeWalletApi | null>(null);

function callSdkDisconnect(sdk: PalisadeIdentitySDK): void {
  const maybe = sdk as PalisadeIdentitySDK & { disconnect?: () => void };
  if (typeof maybe.disconnect === 'function') {
    maybe.disconnect();
  }
}

/**
 * Root-owned Palisade session. Mount once in App so WalletScreen and
 * OffRampOrderScreen share Address/PublicKey across step changes.
 *
 * The SDK class is a process-wide singleton and `off(event)` removes *every*
 * listener for that event, so this provider owns all registration in one place.
 */
export function PalisadeWalletProvider({ children }: { children: ReactNode }) {
  const configured = isPalisadeConfigured();
  const [state, setState] = useState<PalisadeState>({
    status: configured ? 'idle' : 'unconfigured',
    wallet: null,
    error: null,
    intent: null,
  });
  const [cookiesBlocked] = useState(() => (configured ? !canPersistCookie() : false));

  const sdkRef = useRef<PalisadeIdentitySDK | null>(null);
  const pendingRef = useRef(false);
  /** Ignore SDK disconnect while capture/recover owns the session (getWallet 401 race). */
  const retainSessionAcrossSdkDisconnectRef = useRef(false);
  const recoverPendingRef = useRef(false);
  const appliedWalletRef = useRef<Wallet | null>(null);
  const timeoutTimerRef = useRef<number | null>(null);
  const submitTimeoutTimerRef = useRef<number | null>(null);
  const submitResolversRef = useRef<{
    resolve: (data: TransactionApprovedData) => void;
    reject: (err: Error) => void;
  } | null>(null);

  const clearTimeoutTimer = useCallback(() => {
    if (timeoutTimerRef.current !== null) {
      window.clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
  }, []);

  const clearSubmitTimeoutTimer = useCallback(() => {
    if (submitTimeoutTimerRef.current !== null) {
      window.clearTimeout(submitTimeoutTimerRef.current);
      submitTimeoutTimerRef.current = null;
    }
  }, []);

  const settleSubmit = useCallback(() => {
    submitResolversRef.current = null;
    clearSubmitTimeoutTimer();
  }, [clearSubmitTimeoutTimer]);

  const failSubmit = useCallback(
    (err: Error) => {
      if (submitResolversRef.current) {
        submitResolversRef.current.reject(err);
      }
      settleSubmit();
    },
    [settleSubmit],
  );

  useEffect(() => {
    if (!configured) {
      return;
    }

    let active = true;
    let sdk: PalisadeIdentitySDK;
    try {
      sdk = createPalisadeSdk();
    } catch (err) {
      setState({
        status: 'error',
        wallet: null,
        error: err instanceof Error ? err.message : 'Wallet provider is not configured.',
        intent: null,
      });
      return;
    }
    sdkRef.current = sdk;
    const clientId = palisadePublicEnv('VITE_PALISADE_CLIENT_ID') ?? '';

    const settleConnect = () => {
      pendingRef.current = false;
      clearTimeoutTimer();
    };

    const rejectPendingSubmit = (err: Error) => {
      if (submitResolversRef.current) {
        submitResolversRef.current.reject(err);
        submitResolversRef.current = null;
        clearSubmitTimeoutTimer();
      }
    };

    const applyWallet = (wallet: Wallet, source: 'sdk' | 'recovery' = 'sdk') => {
      settleConnect();
      recoverPendingRef.current = false;
      // Only suppress the follow-up SDK disconnect after *our* wallet fetch —
      // a clean SDK connect should still honor later disconnect events.
      retainSessionAcrossSdkDisconnectRef.current = source === 'recovery';
      appliedWalletRef.current = wallet;
      const sdk = sdkRef.current;
      if (sdk) {
        syncPalisadeSdkSession(sdk, wallet);
      }
      if (active) {
        setState((current) => ({
          status: 'connected',
          wallet,
          error: null,
          intent: current.intent,
        }));
      }
    };

    // Capture the popup token, rewrite PAL.auth safely, and load the wallet
    // ourselves — the SDK often fails this step (PAL.ERROR.103) when JWT "="
    // truncates an unencoded cookie.
    const stopTokenCapture = installPalisadeTokenCapture({
      clientId,
      onWallet: (wallet) => {
        if (active) {
          applyWallet(wallet, 'recovery');
        }
      },
      onFailure: (err) => {
        if (!active) {
          return;
        }
        setState((current) =>
          current.wallet
            ? current
            : {
                status: 'error',
                wallet: null,
                error: err.message,
                intent: current.intent,
              },
        );
      },
    });

    sdk.on('connected', (wallet) => {
      applyWallet(wallet, 'sdk');
    });

    sdk.on('error', (error: ErrorInfo) => {
      // While approving a tx, never enter connect-recovery — that swallows the
      // failure and leaves submitEncodedTransaction hanging on "Waiting for passkey…".
      if (submitResolversRef.current) {
        settleConnect();
        recoverPendingRef.current = false;
        retainSessionAcrossSdkDisconnectRef.current = false;
        const message = palisadeErrorMessage(error);
        rejectPendingSubmit(
          new Error(`[${error.code}] ${error.title}: ${error.description}`),
        );
        if (active) {
          setState((current) => ({
            status: 'error',
            wallet: current.wallet,
            error: message,
            intent: current.intent,
          }));
        }
        return;
      }

      const tryRecover =
        error.code === 'PAL.ERROR.103' ||
        error.code === 'PAL.ERROR.012' ||
        error.code === 'PAL.ERROR.008' ||
        error.code === 'PAL.ERROR.102' ||
        // JWT rejected (often truncated cookie / poisoned "undefined" token).
        error.code === 'PAL.ERROR.106';

      // Our capture path may already have applied the wallet; ignore the SDK's
      // follow-up failure in that case. Otherwise wait for the popup token (race)
      // before treating this as a hard failure.
      if (tryRecover) {
        retainSessionAcrossSdkDisconnectRef.current = true;
        recoverPendingRef.current = true;

        if (active) {
          // 106: JWT already rejected — show auth error immediately. Recover may
          // still upgrade to connected if capture stored a fresh token.
          if (error.code === 'PAL.ERROR.106') {
            settleConnect();
            setState((current) =>
              current.wallet
                ? current
                : {
                    status: 'error',
                    wallet: null,
                    error: palisadeErrorMessage(error),
                    intent: current.intent,
                  },
            );
          } else {
            setState((current) =>
              current.wallet
                ? current
                : {
                    status: 'connecting',
                    wallet: null,
                    error: null,
                    intent: current.intent,
                  },
            );
          }
        }
        void recoverPalisadeWallet(clientId, { waitMs: 2500 }).then((wallet) => {
          if (!active) {
            return;
          }
          recoverPendingRef.current = false;
          if (wallet) {
            applyWallet(wallet, 'recovery');
            return;
          }
          setState((current) => {
            if (current.wallet) {
              return current;
            }
            settleConnect();
            retainSessionAcrossSdkDisconnectRef.current = false;
            return {
              status: 'error',
              wallet: null,
              error: palisadeErrorMessage(error),
              intent: current.intent,
            };
          });
        });
        return;
      }

      settleConnect();
      const message = palisadeErrorMessage(error);
      if (active) {
        setState((current) => ({
          status: 'error',
          wallet: current.wallet,
          error: message,
          intent: current.intent,
        }));
      }
    });

    sdk.on('disconnected', () => {
      // A submit in flight must always settle — do not retain across disconnect.
      if (submitResolversRef.current) {
        settleConnect();
        recoverPendingRef.current = false;
        retainSessionAcrossSdkDisconnectRef.current = false;
        rejectPendingSubmit(new Error(SUBMIT_AUTH_MESSAGE));
        appliedWalletRef.current = null;
        if (active) {
          setState((current) => ({
            status: 'error',
            wallet: null,
            error: SUBMIT_AUTH_MESSAGE,
            intent: current.intent,
          }));
        }
        return;
      }

      // After a failed SDK getWallet (401), disconnect() fires even when our
      // capture/recover path still has a valid JWT — keep the React session.
      if (
        retainSessionAcrossSdkDisconnectRef.current &&
        readStoredPalisadeToken() &&
        appliedWalletRef.current
      ) {
        const liveSdk = sdkRef.current;
        if (liveSdk && appliedWalletRef.current) {
          syncPalisadeSdkSession(liveSdk, appliedWalletRef.current);
        }
        return;
      }
      // Recover still running (e.g. 106 with no token yet) — don't wipe error/connecting.
      if (recoverPendingRef.current) {
        return;
      }

      settleConnect();
      appliedWalletRef.current = null;
      retainSessionAcrossSdkDisconnectRef.current = false;
      if (active) {
        setState((current) =>
          current.error
            ? { status: 'error', wallet: null, error: current.error, intent: current.intent }
            : {
                status: 'disconnected',
                wallet: null,
                error: null,
                intent: null,
              },
        );
      }
    });

    sdk.on('transaction-approved', (data: TransactionApprovedData) => {
      if (submitResolversRef.current) {
        submitResolversRef.current.resolve(data);
        settleSubmit();
      }
      if (active) {
        setState((current) => ({
          status: current.wallet ? 'connected' : 'idle',
          wallet: current.wallet,
          error: null,
          intent: current.intent,
        }));
      }
    });

    sdk.on('transaction-rejected', () => {
      if (submitResolversRef.current) {
        submitResolversRef.current.reject(new Error('User rejected the transaction'));
        settleSubmit();
      }
      if (active) {
        setState((current) => ({
          status: current.wallet ? 'connected' : 'idle',
          wallet: current.wallet,
          error: 'You rejected the transaction. Approve with your passkey to continue.',
          intent: current.intent,
        }));
      }
    });

    sdk.on('transaction-failed', (data: TransactionFailedData) => {
      const message = `Transaction failed (${data.transactionStatus}): ${data.reasons.join(', ')}`;
      if (submitResolversRef.current) {
        submitResolversRef.current.reject(new Error(message));
        settleSubmit();
      }
      if (active) {
        setState((current) => ({
          status: 'error',
          wallet: current.wallet,
          error: message,
          intent: current.intent,
        }));
      }
    });

    return () => {
      active = false;
      recoverPendingRef.current = false;
      stopTokenCapture();
      clearTimeoutTimer();
      clearSubmitTimeoutTimer();
      if (submitResolversRef.current) {
        submitResolversRef.current.reject(new Error('Wallet provider unmounted'));
        submitResolversRef.current = null;
      }
      sdk.off('connected');
      sdk.off('error');
      sdk.off('disconnected');
      sdk.off('transaction-approved');
      sdk.off('transaction-rejected');
      sdk.off('transaction-failed');
      sdkRef.current = null;
    };
  }, [configured, clearTimeoutTimer, clearSubmitTimeoutTimer, settleSubmit]);

  const connect = useCallback(
    (intent: PalisadeConnectIntent = 'connect') => {
      const sdk = sdkRef.current;
      if (!sdk) {
        setState((current) => ({
          status: 'error',
          wallet: current.wallet,
          error: 'Wallet provider is still loading. Wait a moment and try again.',
          intent,
        }));
        return;
      }

      pendingRef.current = true;
      setState((current) => ({
        status: 'connecting',
        wallet: current.wallet,
        error: null,
        intent,
      }));

      // Palisade opens its hosted UI via window.open. Blocked popups return null and
      // often emit no error — detect that under the same user gesture as connect().
      const open = window.open.bind(window);
      let openedPopup: Window | null | undefined;
      let openCalls = 0;
      window.open = ((...args: Parameters<typeof window.open>) => {
        openCalls += 1;
        const popup = open(...args);
        openedPopup = popup;
        return popup;
      }) as typeof window.open;

      try {
        sdk.connect();
      } catch (err) {
        pendingRef.current = false;
        window.open = open;
        const raw = err instanceof Error ? err.message : String(err);
        const message = /btoa|Latin1/i.test(raw)
          ? 'Wallet setup failed due to invalid branding text. Reload the page and try again.'
          : raw || 'Could not open the wallet window.';
        setState((current) => ({
          status: 'error',
          wallet: current.wallet,
          error: message,
          intent,
        }));
        return;
      } finally {
        window.open = open;
      }

      if (openCalls > 0 && openedPopup == null) {
        pendingRef.current = false;
        setState((current) => ({
          status: 'error',
          wallet: current.wallet,
          error: POPUP_BLOCKED_MESSAGE,
          intent,
        }));
        return;
      }

      clearTimeoutTimer();
      timeoutTimerRef.current = window.setTimeout(() => {
        if (!pendingRef.current) {
          return;
        }
        pendingRef.current = false;
        setState((current) =>
          current.status === 'connecting'
            ? {
                status: 'error',
                wallet: current.wallet,
                error: POPUP_TIMEOUT_MESSAGE,
                intent: current.intent,
              }
            : current,
        );
      }, POPUP_TIMEOUT_MS);
    },
    [clearTimeoutTimer],
  );

  const disconnect = useCallback(() => {
    pendingRef.current = false;
    retainSessionAcrossSdkDisconnectRef.current = false;
    recoverPendingRef.current = false;
    clearTimeoutTimer();
    failSubmit(new Error('Wallet disconnected'));
    const sdk = sdkRef.current;
    if (sdk) {
      try {
        callSdkDisconnect(sdk);
      } catch {
        // Local clear still proceeds — SDK disconnect is best-effort.
      }
    }
    clearPalisadeAuthSession();
    appliedWalletRef.current = null;
    setState({
      status: configured ? 'disconnected' : 'unconfigured',
      wallet: null,
      error: null,
      intent: null,
    });
  }, [configured, clearTimeoutTimer, failSubmit]);

  const reset = useCallback(() => {
    pendingRef.current = false;
    retainSessionAcrossSdkDisconnectRef.current = false;
    recoverPendingRef.current = false;
    clearTimeoutTimer();
    failSubmit(new Error('Wallet session reset'));
    clearPalisadeAuthSession();
    appliedWalletRef.current = null;
    setState({
      status: configured ? 'idle' : 'unconfigured',
      wallet: null,
      error: null,
      intent: null,
    });
  }, [configured, clearTimeoutTimer, failSubmit]);

  const submitEncodedTransaction = useCallback(
    (encodedTransaction: string) => {
      const sdk = sdkRef.current;
      if (!sdk) {
        return Promise.reject(new Error('Wallet provider is not ready. Connect again.'));
      }
      if (submitResolversRef.current) {
        return Promise.reject(new Error('Another transaction is already awaiting approval.'));
      }

      // Recovered wallets (PAL.ERROR.103 path) can leave SDK isConnected=false while
      // React still has Address/PublicKey — rehydrate auth cookie + flag before approve.
      const wallet = state.wallet;
      if (wallet) {
        const synced = syncPalisadeSdkSession(sdk, wallet, { requireToken: true });
        if (!synced || !ensurePalisadeAuthCookieForSdk()) {
          return Promise.reject(new Error(SUBMIT_AUTH_MESSAGE));
        }
      } else if (!(sdk as { isConnected?: boolean }).isConnected) {
        return Promise.reject(
          new Error('Connect your wallet before approving a transaction.'),
        );
      } else if (!ensurePalisadeAuthCookieForSdk()) {
        return Promise.reject(new Error(SUBMIT_AUTH_MESSAGE));
      }

      // Do not suppress disconnects during approval — auth failures must settle.
      retainSessionAcrossSdkDisconnectRef.current = false;
      recoverPendingRef.current = false;

      return new Promise<TransactionApprovedData>((resolve, reject) => {
        submitResolversRef.current = { resolve, reject };
        setState((current) => ({
          status: 'submitting',
          wallet: current.wallet,
          error: null,
          intent: current.intent,
        }));

        clearSubmitTimeoutTimer();
        submitTimeoutTimerRef.current = window.setTimeout(() => {
          if (!submitResolversRef.current) {
            return;
          }
          failSubmit(new Error(SUBMIT_TIMEOUT_MESSAGE));
          setState((current) => ({
            status: 'error',
            wallet: current.wallet,
            error: SUBMIT_TIMEOUT_MESSAGE,
            intent: current.intent,
          }));
        }, SUBMIT_TIMEOUT_MS);

        // Detect popup-blocked placeholder (SDK opens about:blank before the API call).
        const open = window.open.bind(window);
        let openedPopup: Window | null | undefined;
        let openCalls = 0;
        window.open = ((...args: Parameters<typeof window.open>) => {
          openCalls += 1;
          const popup = open(...args);
          openedPopup = popup;
          return popup;
        }) as typeof window.open;

        void (async () => {
          try {
            await sdk.submitTransaction(encodedTransaction);
          } catch (err: unknown) {
            failSubmit(err instanceof Error ? err : new Error(String(err)));
            setState((current) => ({
              status: 'error',
              wallet: current.wallet,
              error: err instanceof Error ? err.message : 'Failed to submit transaction',
              intent: current.intent,
            }));
            return;
          } finally {
            window.open = open;
          }

          if (openCalls > 0 && openedPopup == null && submitResolversRef.current) {
            failSubmit(new Error(POPUP_BLOCKED_MESSAGE));
            setState((current) => ({
              status: 'error',
              wallet: current.wallet,
              error: POPUP_BLOCKED_MESSAGE,
              intent: current.intent,
            }));
          }
          // Successful path: SDK opened the approve UI; wait for transaction-* events.
        })();
      });
    },
    [state.wallet, clearSubmitTimeoutTimer, failSubmit],
  );

  const value = useMemo<PalisadeWalletApi>(
    () => ({
      configured,
      cookiesBlocked,
      status: state.status,
      wallet: state.wallet,
      error: state.error,
      intent: state.intent,
      connect,
      disconnect,
      reset,
      submitEncodedTransaction,
    }),
    [
      configured,
      cookiesBlocked,
      state.status,
      state.wallet,
      state.error,
      state.intent,
      connect,
      disconnect,
      reset,
      submitEncodedTransaction,
    ],
  );

  return createElement(PalisadeWalletContext.Provider, { value }, children);
}

/**
 * Drives the Palisade Identity SDK connect/create + submit flow.
 * Must be used under PalisadeWalletProvider.
 */
export function usePalisadeWallet(): PalisadeWalletApi {
  const ctx = useContext(PalisadeWalletContext);
  if (!ctx) {
    throw new Error('usePalisadeWallet must be used within PalisadeWalletProvider');
  }
  return ctx;
}
