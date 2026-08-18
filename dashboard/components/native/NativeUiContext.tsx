'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type FundsView = 'selection' | 'receive' | 'send' | 'add-money' | 'connect-bank';

interface NativeUiValue {
  fundsOpen: boolean;
  fundsView: FundsView;
  rampOpen: boolean;
  openFunds: (view?: FundsView) => void;
  closeFunds: () => void;
  openRamp: () => void;
  closeRamp: () => void;
}

const NativeUiContext = createContext<NativeUiValue | null>(null);

export function useNativeUi() {
  const ctx = useContext(NativeUiContext);
  if (!ctx) {
    throw new Error('useNativeUi must be used inside NativeUiProvider');
  }
  return ctx;
}

export function NativeUiProvider({ children }: { children: ReactNode }) {
  const [fundsOpen, setFundsOpen] = useState(false);
  const [fundsView, setFundsView] = useState<FundsView>('selection');
  const [rampOpen, setRampOpen] = useState(false);

  const openFunds = useCallback((view: FundsView = 'selection') => {
    setFundsView(view);
    setFundsOpen(true);
  }, []);

  const closeFunds = useCallback(() => {
    setFundsOpen(false);
    setFundsView('selection');
  }, []);

  const openRamp = useCallback(() => {
    setFundsOpen(false);
    setRampOpen(true);
  }, []);

  const closeRamp = useCallback(() => setRampOpen(false), []);

  const value = useMemo(
    () => ({ fundsOpen, fundsView, rampOpen, openFunds, closeFunds, openRamp, closeRamp }),
    [closeFunds, closeRamp, fundsOpen, fundsView, openFunds, openRamp, rampOpen],
  );

  return <NativeUiContext.Provider value={value}>{children}</NativeUiContext.Provider>;
}
