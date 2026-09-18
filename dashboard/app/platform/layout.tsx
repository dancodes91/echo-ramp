'use client';

import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';
import CssBaseline from '@mui/material/CssBaseline';
import type { ReactNode } from 'react';

import { NativeShell } from '@/components/native/NativeShell';
import { PlatformProvider } from '@/components/platform/PlatformProvider';
import { AppErrorBoundary } from '@/components/system/AppErrorBoundary';
import { ToastProvider } from '@/components/system/ToastProvider';
import { PalisadeWalletProvider } from '@/lib/palisade';
import { EchoPrivyProviders } from '@/lib/privy';
import { QueryProvider } from '@/lib/query/client';
import { EchoThemeProvider } from '@/theme/ThemeContext';

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return (
    <AppRouterCacheProvider>
      <EchoThemeProvider>
        <CssBaseline />
        <QueryProvider>
          <ToastProvider>
            <PlatformProvider>
              <EchoPrivyProviders>
                <PalisadeWalletProvider>
                  <AppErrorBoundary>
                    <NativeShell>{children}</NativeShell>
                  </AppErrorBoundary>
                </PalisadeWalletProvider>
              </EchoPrivyProviders>
            </PlatformProvider>
          </ToastProvider>
        </QueryProvider>
      </EchoThemeProvider>
    </AppRouterCacheProvider>
  );
}
