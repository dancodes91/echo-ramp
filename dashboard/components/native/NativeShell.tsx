'use client';

import { Alert, Box, Container } from '@mui/material';
import type { ReactNode } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { PageSkeleton } from '@/components/system/QueryState';

import { AppsShelf } from './AppsShelf';
import { FundsModal } from './FundsModal';
import { NativeBottomNav } from './NativeBottomNav';
import { NativeSidebar } from './NativeSidebar';
import { NativeTopBar } from './NativeTopBar';
import { NativeUiProvider, useNativeUi } from './NativeUiContext';

function ShellChrome({ children }: { children: ReactNode }) {
  const { loading, error } = usePlatform();
  const { appsOpen, closeApps } = useNativeUi();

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
              <PageSkeleton />
            ) : (
              children
            )}
          </Container>
        </Box>
      </Box>
      <NativeBottomNav />
      <FundsModal />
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
