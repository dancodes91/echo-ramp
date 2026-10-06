'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

import type { FinanceRole } from '@/lib/finance/model';

const FinancePreviewContext = createContext<{
  role: FinanceRole;
  setRole: (role: FinanceRole) => void;
} | null>(null);

export function FinancePreviewProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<FinanceRole>('supplier');
  return <FinancePreviewContext.Provider value={{ role, setRole }}>{children}</FinancePreviewContext.Provider>;
}

export function useFinancePreview() {
  const value = useContext(FinancePreviewContext);
  if (!value) {
    throw new Error('Finance preview is missing.');
  }
  return value;
}
