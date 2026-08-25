'use client';

import CloseIcon from '@mui/icons-material/Close';
import { Box, Dialog, IconButton, Typography } from '@mui/material';
import Script from 'next/script';
import { useCallback, useEffect, useRef, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { createOnRampClientSession } from '@/lib/authApi';
import { API_BASE, WIDGET_BASE } from '@/lib/config';
import { createDevSession } from '@/lib/devApi';
import type { MountHandle } from '@/lib/types';

import { useNativeUi } from './NativeUiContext';

const HOST_ID = 'echo-ramp-native';
const PLATFORM_STUB_USER = 'platform_ubo';

export function RampWidgetDialog() {
  const { rampOpen, rampDirection, closeRamp } = useNativeUi();
  const { activeAccount, token, cognitoConfigured } = usePlatform();
  const [sdkReady, setSdkReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountRef = useRef<MountHandle | null>(null);

  const destroy = useCallback(() => {
    if (mountRef.current) {
      try {
        mountRef.current.destroy();
      } catch {
        // ignore
      }
      mountRef.current = null;
    }
  }, []);

  useEffect(() => () => destroy(), [destroy]);

  useEffect(() => {
    if (!rampOpen || !sdkReady) {
      return;
    }

    let cancelled = false;
    const run = async () => {
      setError(null);
      destroy();
      try {
        let clientToken: string;
        if (cognitoConfigured) {
          if (!token) {
            throw new Error('Sign in required before adding money.');
          }
          const created = await createOnRampClientSession(token, {
            accountId: activeAccount?.account_id,
            direction: rampDirection === 'off_ramp' ? 'off_ramp' : 'on_ramp',
          });
          clientToken = created.client_token;
        } else {
          const created = await createDevSession({
            direction: rampDirection,
            amount: '1000.00',
            currency: 'USD',
            integrator_user_id: PLATFORM_STUB_USER,
            account_id: activeAccount?.account_id,
          });
          clientToken = created.client_token;
        }
        if (cancelled) {
          return;
        }
        if (!window.EchoRamp?.mount) {
          throw new Error('EchoRamp SDK not loaded.');
        }
        const host = document.getElementById(HOST_ID);
        if (host) {
          host.innerHTML = '';
        }
        mountRef.current = window.EchoRamp.mount(`#${HOST_ID}`, {
          clientToken,
          environment: 'sandbox',
          apiBaseUrl: API_BASE,
          widgetBaseUrl: WIDGET_BASE,
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not start Add money');
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    activeAccount?.account_id,
    cognitoConfigured,
    destroy,
    rampDirection,
    rampOpen,
    sdkReady,
    token,
  ]);

  const title = rampDirection === 'off_ramp' ? 'Cash out' : 'Add money';

  return (
    <>
      <Script src="/sdk/echo-ramp.js" onReady={() => setSdkReady(true)} />
      <Dialog open={rampOpen} onClose={closeRamp} maxWidth="sm" fullWidth>
        <Box sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Typography variant="h6">{title}</Typography>
          <IconButton
            onClick={() => {
              destroy();
              closeRamp();
            }}
          >
            <CloseIcon />
          </IconButton>
        </Box>
        {error ? (
          <Typography color="error" sx={{ px: 2, pb: 2 }}>
            {error}
          </Typography>
        ) : null}
        <Box sx={{ minHeight: 520, px: 2, pb: 2 }}>
          <div id={HOST_ID} />
        </Box>
      </Dialog>
    </>
  );
}
