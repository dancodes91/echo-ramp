import type { Metadata, Viewport } from 'next';
import { Inter_Tight } from 'next/font/google';
import type { ReactNode } from 'react';

import { MarketingShell } from '@/components/landing/MarketingShell';

const display = Inter_Tight({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-display',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#100F26',
};

export const metadata: Metadata = {
  title: {
    default: 'Rheza',
    template: '%s — Rheza',
  },
  description:
    'Pay suppliers, collect from buyers, and lock payment until goods arrive. Rheza never holds the money.',
};

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className={display.variable}>
      <MarketingShell>{children}</MarketingShell>
    </div>
  );
}
