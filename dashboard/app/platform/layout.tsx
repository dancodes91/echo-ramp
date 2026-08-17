'use client';

import type { ReactNode } from 'react';

import { PlatformProvider } from '@/components/platform/PlatformProvider';

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return <PlatformProvider>{children}</PlatformProvider>;
}
