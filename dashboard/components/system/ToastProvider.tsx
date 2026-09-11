'use client';

import { Alert, Snackbar, Stack } from '@mui/material';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

type ToastSeverity = 'success' | 'info' | 'warning' | 'error';

interface ToastItem {
  id: number;
  message: string;
  severity: ToastSeverity;
}

interface ToastApi {
  push: (message: string, severity?: ToastSeverity) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const push = useCallback((message: string, severity: ToastSeverity = 'info') => {
    setToasts((current) => [...current, { id: Date.now() + current.length, message, severity }]);
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      push,
      success: (message) => push(message, 'success'),
      error: (message) => push(message, 'error'),
      info: (message) => push(message, 'info'),
    }),
    [push],
  );

  const current = toasts[0] ?? null;

  return (
    <ToastContext.Provider value={api}>
      {children}
      <Snackbar
        open={Boolean(current)}
        autoHideDuration={4000}
        onClose={() => setToasts((items) => items.slice(1))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {current ? (
          <Alert
            severity={current.severity}
            variant="filled"
            onClose={() => setToasts((items) => items.slice(1))}
            sx={{ minWidth: { xs: 280, sm: 360 } }}
          >
            <Stack>{current.message}</Stack>
          </Alert>
        ) : undefined}
      </Snackbar>
    </ToastContext.Provider>
  );
}
