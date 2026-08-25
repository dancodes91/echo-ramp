'use client';

import { Alert, Box, CircularProgress, Container, Stack } from '@mui/material';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';

import { AppsShelf } from './AppsShelf';
import { FundsModal } from './FundsModal';
import { NativeBottomNav } from './NativeBottomNav';
import { NativeSidebar } from './NativeSidebar';
import { NativeTopBar } from './NativeTopBar';
import { NativeUiProvider, useNativeUi } from './NativeUiContext';
import { RampWidgetDialog } from './RampWidgetDialog';

function ShellChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname === '/platform/auth' || pathname?.startsWith('/platform/auth/');
  const { loading, error } = usePlatform();
  const { appsOpen, closeApps } = useNativeUi();

  if (isAuthPage) {
    return <>{children}</>;
  }

  return (
    <>
      <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default', overflow: 'visible' }}>
        <NativeSidebar />
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <NativeTopBar />
          <Container
            maxWidth="xl"
            sx={{
              py: 3,
              flex: 1,
              pb: { xs: 10, md: 3 },
            }}
          >
            {error ? (
              <Alert severity="error" sx={{ mb: 2 }}>
                {error}
              </Alert>
            ) : null}
            {loading ? (
              <Stack alignItems="center" sx={{ py: 8 }}>
                <CircularProgress />
              </Stack>
            ) : (
              children
            )}
          </Container>
        </Box>
      </Box>
      <NativeBottomNav />
      <FundsModal />
      <RampWidgetDialog />
      <AppsShelf open={appsOpen} onClose={closeApps} />
    </>
  );
}

export function NativeShell({ children }: { children: ReactNode }) {
  return (
    <NativeUiProvider>
      <ShellChrome>{children}</ShellChrome>
    </NativeUiProvider>
  );
}
