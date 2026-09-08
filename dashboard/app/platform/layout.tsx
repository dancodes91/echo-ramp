'use client';

import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';
import CssBaseline from '@mui/material/CssBaseline';
import type { ReactNode } from 'react';

import { NativeShell } from '@/components/native/NativeShell';
import { PlatformProvider } from '@/components/platform/PlatformProvider';
import { PalisadeWalletProvider } from '@/lib/palisade';
import { EchoPrivyProviders } from '@/lib/privy';
import { EchoThemeProvider } from '@/theme/ThemeContext';

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return (
    <AppRouterCacheProvider>
      <EchoThemeProvider>
        <CssBaseline />
        <PlatformProvider>
          <EchoPrivyProviders>
            <PalisadeWalletProvider>
              <NativeShell>{children}</NativeShell>
            </PalisadeWalletProvider>
          </EchoPrivyProviders>
        </PlatformProvider>
      </EchoThemeProvider>
    </AppRouterCacheProvider>
  );
}
