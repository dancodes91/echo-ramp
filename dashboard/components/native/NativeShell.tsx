'use client';

import { Alert, Box, CircularProgress, Container, Stack } from '@mui/material';
import type { ReactNode } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';

import { FundsModal } from './FundsModal';
import { NativeSidebar } from './NativeSidebar';
import { NativeTopBar } from './NativeTopBar';
import { NativeUiProvider } from './NativeUiContext';
import { RampWidgetDialog } from './RampWidgetDialog';

export function NativeShell({ children }: { children: ReactNode }) {
  const { loading, error } = usePlatform();

  return (
    <NativeUiProvider>
      <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default', overflow: 'visible' }}>
        <NativeSidebar />
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <NativeTopBar />
          <Container maxWidth="xl" sx={{ py: 3, flex: 1 }}>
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
      <FundsModal />
      <RampWidgetDialog />
    </NativeUiProvider>
  );
}
