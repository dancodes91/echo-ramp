import type { ReactNode } from 'react';

import '../globals.css';
import { AppShell } from '@/components/AppShell';
import { OpsChrome } from '@/components/ops/OpsChrome';

export default function OpsLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell>
      <OpsChrome>{children}</OpsChrome>
    </AppShell>
  );
}
