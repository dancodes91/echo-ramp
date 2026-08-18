'use client';

import snsWebSdk from '@sumsub/websdk';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { useEffect, useRef, useState } from 'react';

import { getBusinessApplication, getBusinessKybToken, type BusinessApplication } from '@/lib/platformApi';

function isStubSumsubToken(token: string): boolean {
  return token.startsWith('stub-sumsub-token-');
}

export function BusinessKybSdk({
  clientToken,
  accountId,
  accessToken,
  onStatus,
}: {
  clientToken: string;
  accountId: string;
  accessToken: string;
  onStatus: (application: BusinessApplication) => void;
}) {
  const mounted = useRef(false);
  const stubMode = isStubSumsubToken(accessToken);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (stubMode || mounted.current || !accessToken) {
      return;
    }
    mounted.current = true;
    const instance = snsWebSdk
      .init(accessToken, async () => {
        const refreshed = await getBusinessKybToken(clientToken, accountId);
        return refreshed.external_token ?? accessToken;
      })
      .withConf({ lang: 'en' })
      .withOptions({ addViewportTag: false, adaptIframeHeight: true })
      .on('idCheck.onApplicantStatusChanged', () => {
        void getBusinessApplication(clientToken, accountId).then(onStatus);
      })
      .build();
    instance.launch('#sumsub-kyb-container');
  }, [accessToken, accountId, clientToken, onStatus, stubMode]);

  useEffect(() => {
    if (!stubMode) {
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const status = await getBusinessApplication(clientToken, accountId);
        if (!cancelled) {
          onStatus(status);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to check verification status');
        }
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [accountId, clientToken, onStatus, stubMode]);

  if (stubMode) {
    return (
      <Stack spacing={2}>
        <Alert severity="info">
          Company verification is waiting on Sumsub. In this local stub, complete the application from
          the partner webhook or wait for status to advance.
        </Alert>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Button variant="outlined" onClick={() => void getBusinessApplication(clientToken, accountId).then(onStatus)}>
          Refresh status
        </Button>
      </Stack>
    );
  }

  return (
    <Box>
      <Typography color="text.secondary" sx={{ mb: 2, fontSize: '0.9rem' }}>
        Search your company, upload documents, and complete director or UBO checks in the Sumsub flow.
      </Typography>
      <Box id="sumsub-kyb-container" sx={{ minHeight: 480 }} />
    </Box>
  );
}
