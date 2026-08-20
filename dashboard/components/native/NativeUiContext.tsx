'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type FundsView = 'selection' | 'receive' | 'send' | 'add-money' | 'connect-bank';
export type RampDirection = 'on_ramp' | 'off_ramp';

interface NativeUiValue {
  fundsOpen: boolean;
  fundsView: FundsView;
  rampOpen: boolean;
  rampDirection: RampDirection;
  appsOpen: boolean;
  openFunds: (view?: FundsView) => void;
  closeFunds: () => void;
  openRamp: (direction?: RampDirection) => void;
  closeRamp: () => void;
  openApps: () => void;
  closeApps: () => void;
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
  const [rampDirection, setRampDirection] = useState<RampDirection>('on_ramp');
  const [appsOpen, setAppsOpen] = useState(false);

  const openFunds = useCallback((view: FundsView = 'selection') => {
    setFundsView(view);
    setFundsOpen(true);
  }, []);

  const closeFunds = useCallback(() => {
    setFundsOpen(false);
    setFundsView('selection');
  }, []);

  const openRamp = useCallback((direction: RampDirection = 'on_ramp') => {
    setFundsOpen(false);
    setRampDirection(direction);
    setRampOpen(true);
  }, []);

  const closeRamp = useCallback(() => setRampOpen(false), []);
  const openApps = useCallback(() => setAppsOpen(true), []);
  const closeApps = useCallback(() => setAppsOpen(false), []);

  const value = useMemo(
    () => ({
      fundsOpen,
      fundsView,
      rampOpen,
      rampDirection,
      appsOpen,
      openFunds,
      closeFunds,
      openRamp,
      closeRamp,
      openApps,
      closeApps,
    }),
    [
      appsOpen,
      closeApps,
      closeFunds,
      closeRamp,
      fundsOpen,
      fundsView,
      openApps,
      openFunds,
      openRamp,
      rampDirection,
      rampOpen,
    ],
  );

  return <NativeUiContext.Provider value={value}>{children}</NativeUiContext.Provider>;
}
