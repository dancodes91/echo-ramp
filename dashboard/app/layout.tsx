import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AppShell } from '@/components/AppShell';

import './globals.css';

export const metadata: Metadata = {
  title: 'Echo Ramp — Integrator Dashboard',
  description: 'Integrator dashboard and Ramp Console for Echo Ramp',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
