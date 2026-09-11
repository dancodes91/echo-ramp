'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type FundsView = 'selection' | 'receive' | 'send' | 'add-money' | 'cash-out' | 'connect-bank';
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
  openAddMoney: () => void;
  openCashOut: () => void;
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
  const router = useRouter();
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
    setRampOpen(false);
    setFundsOpen(false);
    router.push(direction === 'off_ramp' ? '/platform/cash-out' : '/platform/add-money');
  }, [router]);

  const closeRamp = useCallback(() => setRampOpen(false), []);

  const openAddMoney = useCallback(() => {
    setRampOpen(false);
    setFundsOpen(false);
    router.push('/platform/add-money');
  }, [router]);

  const openCashOut = useCallback(() => {
    setRampOpen(false);
    setFundsOpen(false);
    router.push('/platform/cash-out');
  }, [router]);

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
      openAddMoney,
      openCashOut,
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
      openAddMoney,
      openApps,
      openCashOut,
      openFunds,
      openRamp,
      rampDirection,
      rampOpen,
    ],
  );

  return <NativeUiContext.Provider value={value}>{children}</NativeUiContext.Provider>;
}
