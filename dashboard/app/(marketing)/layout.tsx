import localFont from 'next/font/local';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { MarketingShell } from '@/components/landing/MarketingShell';

// Same reason as the root layout: do not fetch this face from Google Fonts during the build.
const display = localFont({
  src: '../../node_modules/@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2',
  weight: '100 900',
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
