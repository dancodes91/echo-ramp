import { useCallback, useEffect, useRef, useState } from 'react';

import { canPersistCookie } from '../lib/browser-capabilities.js';
import {
  createPalisadeSdk,
  isPalisadeConfigured,
  type ErrorInfo,
  type PalisadeIdentitySDK,
  type Wallet,
} from '../lib/palisade.js';

export type PalisadeStatus = 'unconfigured' | 'idle' | 'connecting' | 'connected' | 'error';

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
    default:
      return error.description || 'Could not connect your wallet. Please try again.';
  }
}

interface PalisadeState {
  status: PalisadeStatus;
  wallet: Wallet | null;
  error: string | null;
}

/**
 * Drives the Palisade Identity SDK connect/create flow.
 *
 * The SDK class is a process-wide singleton and `off(event)` removes *every*
 * listener for that event, so this hook owns registration in one place: it
 * binds once per mount and re-reads the latest callbacks through a ref. That
 * keeps StrictMode's double-mount from leaving a half-detached listener set.
 */
export function usePalisadeWallet() {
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

    const settle = () => {
      pendingRef.current = false;
      clearHintTimer();
    };

    sdk.on('connected', (wallet) => {
      settle();
      if (active) {
        setState({ status: 'connected', wallet, error: null });
      }
    });

    sdk.on('error', (error: ErrorInfo) => {
      settle();
      if (active) {
        setState((current) => ({
          status: 'error',
          wallet: current.wallet,
          error: palisadeErrorMessage(error),
        }));
      }
    });

    // The SDK also disconnects itself after some errors, so keep any message
    // that was just set rather than resetting to a clean idle state.
    sdk.on('disconnected', () => {
      settle();
      if (active) {
        setState((current) =>
          current.error
            ? { status: 'error', wallet: null, error: current.error }
            : { status: 'idle', wallet: null, error: null },
        );
      }
    });

    return () => {
      active = false;
      clearHintTimer();
      sdk.off('connected');
      sdk.off('error');
      sdk.off('disconnected');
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
    setState({ status: configured ? 'idle' : 'unconfigured', wallet: null, error: null });
  }, [configured, clearHintTimer]);

  return {
    configured,
    cookiesBlocked,
    status: state.status,
    wallet: state.wallet,
    error: state.error,
    connect,
    reset,
  };
}
