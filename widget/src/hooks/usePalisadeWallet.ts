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

import { canPersistCookie } from '../lib/browser-capabilities.js';
import {
  createPalisadeSdk,
  isPalisadeConfigured,
  type ErrorInfo,
  type PalisadeIdentitySDK,
  type TransactionApprovedData,
  type TransactionFailedData,
  type Wallet,
} from '../lib/palisade.js';
import {
  installPalisadeTokenCapture,
  recoverPalisadeWallet,
} from '../lib/palisade-session.js';

export type PalisadeStatus =
  | 'unconfigured'
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'submitting'
  | 'error';

/** Only surface an error if the popup never completes — not while the user is in it. */
const POPUP_TIMEOUT_MS = 120_000;

const POPUP_BLOCKED_MESSAGE =
  'The wallet window was blocked. Allow pop-ups for this page (and for the embedded widget), then try again.';

const POPUP_TIMEOUT_MESSAGE =
  'No response from the wallet window. Allow pop-ups for this page, complete the passkey step if a window opened, or use your own XRPL address instead.';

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
      return 'Wallet connected, but details could not be loaded. Retrying… If this persists, hard-refresh or use your own XRPL address.';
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
    default:
      return error.description || 'Could not connect your wallet. Please try again.';
  }
}

interface PalisadeState {
  status: PalisadeStatus;
  wallet: Wallet | null;
  error: string | null;
}

export interface PalisadeWalletApi {
  configured: boolean;
  cookiesBlocked: boolean;
  status: PalisadeStatus;
  wallet: Wallet | null;
  error: string | null;
  connect: () => void;
  reset: () => void;
  /**
   * Prefer submitTransaction — Palisade signs with the passkey and broadcasts.
   * Must share the same listener owner as connect (SDK off() is global).
   */
  submitEncodedTransaction: (encodedTransaction: string) => Promise<TransactionApprovedData>;
}

const PalisadeWalletContext = createContext<PalisadeWalletApi | null>(null);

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
  });
  const [cookiesBlocked] = useState(() => (configured ? !canPersistCookie() : false));

  const sdkRef = useRef<PalisadeIdentitySDK | null>(null);
  const pendingRef = useRef(false);
  const timeoutTimerRef = useRef<number | null>(null);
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
      });
      return;
    }
    sdkRef.current = sdk;
    const clientId = import.meta.env.VITE_PALISADE_CLIENT_ID ?? '';

    const settleConnect = () => {
      pendingRef.current = false;
      clearTimeoutTimer();
    };

    const settleSubmit = () => {
      submitResolversRef.current = null;
    };

    const applyWallet = (wallet: Wallet) => {
      settleConnect();
      if (active) {
        setState({ status: 'connected', wallet, error: null });
      }
    };

    // Capture the popup token, rewrite PAL.auth safely, and load the wallet
    // ourselves — the SDK often fails this step (PAL.ERROR.103) when JWT "=" 
    // truncates an unencoded cookie.
    const stopTokenCapture = installPalisadeTokenCapture({
      clientId,
      onWallet: (wallet) => {
        if (active) {
          applyWallet(wallet);
        }
      },
    });

    sdk.on('connected', (wallet) => {
      applyWallet(wallet);
    });

    sdk.on('error', (error: ErrorInfo) => {
      const tryRecover =
        error.code === 'PAL.ERROR.103' ||
        error.code === 'PAL.ERROR.012' ||
        error.code === 'PAL.ERROR.008' ||
        error.code === 'PAL.ERROR.102';

      // Our capture path may already have applied the wallet; ignore the SDK's
      // follow-up failure in that case.
      if (tryRecover) {
        void recoverPalisadeWallet(clientId).then((wallet) => {
          if (!active) {
            return;
          }
          if (wallet) {
            applyWallet(wallet);
            return;
          }
          setState((current) => {
            if (current.wallet) {
              return current;
            }
            settleConnect();
            return {
              status: 'error',
              wallet: null,
              error: palisadeErrorMessage(error),
            };
          });
        });
        return;
      }

      settleConnect();
      const message = palisadeErrorMessage(error);
      if (submitResolversRef.current) {
        submitResolversRef.current.reject(
          new Error(`[${error.code}] ${error.title}: ${error.description}`),
        );
        settleSubmit();
      }
      if (active) {
        setState((current) => ({
          status: 'error',
          wallet: current.wallet,
          error: message,
        }));
      }
    });

    sdk.on('disconnected', () => {
      settleConnect();
      if (submitResolversRef.current) {
        submitResolversRef.current.reject(new Error('Wallet disconnected before approval completed'));
        settleSubmit();
      }
      if (active) {
        setState((current) =>
          current.error
            ? { status: 'error', wallet: null, error: current.error }
            : { status: 'idle', wallet: null, error: null },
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
        }));
      }
    });

    return () => {
      active = false;
      stopTokenCapture();
      clearTimeoutTimer();
      if (submitResolversRef.current) {
        submitResolversRef.current.reject(new Error('Wallet provider unmounted'));
        settleSubmit();
      }
      sdk.off('connected');
      sdk.off('error');
      sdk.off('disconnected');
      sdk.off('transaction-approved');
      sdk.off('transaction-rejected');
      sdk.off('transaction-failed');
      sdkRef.current = null;
    };
  }, [configured, clearTimeoutTimer]);

  const connect = useCallback(() => {
    const sdk = sdkRef.current;
    if (!sdk) {
      setState((current) => ({
        status: 'error',
        wallet: current.wallet,
        error: 'Wallet provider is still loading. Wait a moment and try again.',
      }));
      return;
    }

    pendingRef.current = true;
    setState((current) => ({ status: 'connecting', wallet: current.wallet, error: null }));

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
            }
          : current,
      );
    }, POPUP_TIMEOUT_MS);
  }, [clearTimeoutTimer]);

  const reset = useCallback(() => {
    pendingRef.current = false;
    clearTimeoutTimer();
    if (submitResolversRef.current) {
      submitResolversRef.current.reject(new Error('Wallet session reset'));
      submitResolversRef.current = null;
    }
    setState({ status: configured ? 'idle' : 'unconfigured', wallet: null, error: null });
  }, [configured, clearTimeoutTimer]);

  const submitEncodedTransaction = useCallback((encodedTransaction: string) => {
    const sdk = sdkRef.current;
    if (!sdk) {
      return Promise.reject(new Error('Wallet provider is not ready. Connect again.'));
    }
    if (submitResolversRef.current) {
      return Promise.reject(new Error('Another transaction is already awaiting approval.'));
    }

    return new Promise<TransactionApprovedData>((resolve, reject) => {
      submitResolversRef.current = { resolve, reject };
      setState((current) => ({
        status: 'submitting',
        wallet: current.wallet,
        error: null,
      }));

      void sdk.submitTransaction(encodedTransaction).catch((err: unknown) => {
        if (submitResolversRef.current) {
          submitResolversRef.current.reject(
            err instanceof Error ? err : new Error(String(err)),
          );
          submitResolversRef.current = null;
        }
        setState((current) => ({
          status: 'error',
          wallet: current.wallet,
          error: err instanceof Error ? err.message : 'Failed to submit transaction',
        }));
      });
    });
  }, []);

  const value = useMemo<PalisadeWalletApi>(
    () => ({
      configured,
      cookiesBlocked,
      status: state.status,
      wallet: state.wallet,
      error: state.error,
      connect,
      reset,
      submitEncodedTransaction,
    }),
    [
      configured,
      cookiesBlocked,
      state.status,
      state.wallet,
      state.error,
      connect,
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
    // Fallback for tests / harness pages that render the hook without a
    // provider — still construct a local provider-less adapter.
    throw new Error('usePalisadeWallet must be used within PalisadeWalletProvider');
  }
  return ctx;
}
