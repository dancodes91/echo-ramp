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

export type PalisadeStatus =
  | 'unconfigured'
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'submitting'
  | 'error';

/** Shown if the popup never responds — window.open returning null is silent. */
const POPUP_HINT_MS = 4000;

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
    case 'PAL.ERROR.010':
      return 'The passkey could not be created. Try again, or use a different device.';
    case 'PAL.ERROR.101':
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
  const hintTimerRef = useRef<number | null>(null);
  const submitResolversRef = useRef<{
    resolve: (data: TransactionApprovedData) => void;
    reject: (err: Error) => void;
  } | null>(null);

  const clearHintTimer = useCallback(() => {
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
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

    const settleConnect = () => {
      pendingRef.current = false;
      clearHintTimer();
    };

    const settleSubmit = () => {
      submitResolversRef.current = null;
    };

    sdk.on('connected', (wallet) => {
      settleConnect();
      if (active) {
        setState({ status: 'connected', wallet, error: null });
      }
    });

    sdk.on('error', (error: ErrorInfo) => {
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
      clearHintTimer();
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
  }, [configured, clearHintTimer]);

  const connect = useCallback(() => {
    const sdk = sdkRef.current;
    if (!sdk) {
      return;
    }
    pendingRef.current = true;
    setState((current) => ({ status: 'connecting', wallet: current.wallet, error: null }));
    sdk.connect();

    clearHintTimer();
    hintTimerRef.current = window.setTimeout(() => {
      if (!pendingRef.current) {
        return;
      }
      setState((current) =>
        current.status === 'connecting'
          ? {
              status: 'connecting',
              wallet: current.wallet,
              error:
                'Waiting for the wallet window. If nothing opened, allow pop-ups for this page and try again.',
            }
          : current,
      );
    }, POPUP_HINT_MS);
  }, [clearHintTimer]);

  const reset = useCallback(() => {
    pendingRef.current = false;
    clearHintTimer();
    if (submitResolversRef.current) {
      submitResolversRef.current.reject(new Error('Wallet session reset'));
      submitResolversRef.current = null;
    }
    setState({ status: configured ? 'idle' : 'unconfigured', wallet: null, error: null });
  }, [configured, clearHintTimer]);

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
