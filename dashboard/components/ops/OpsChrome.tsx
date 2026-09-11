'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

import { AdminGate } from '@/components/ops/AdminGate';

export function OpsChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname.startsWith('/console')) {
    return <>{children}</>;
  }
  return <AdminGate>{children}</AdminGate>;
}
