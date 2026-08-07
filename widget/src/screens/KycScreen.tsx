import { useEffect, useRef, useState } from 'react';
import snsWebSdk from '@sumsub/websdk';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card } from '../components/ui.js';
import { emitWidgetEvent } from '../bridge/post-message.js';

interface KycScreenProps {
  api: ApiClient;
  accessToken: string;
  onComplete: () => void;
}

/** Stub adapter tokens are not valid Sumsub JWTs — launching WebSDK shows “session expired”. */
export function isStubSumsubToken(token: string): boolean {
  return token.startsWith('stub-sumsub-token-');
}

export function KycScreen({ api, accessToken, onComplete }: KycScreenProps) {
  const mounted = useRef(false);
  const stubMode = isStubSumsubToken(accessToken);
  const [polling, setPolling] = useState(stubMode);
  const [error, setError] = useState<string | null>(null);

  // Live Sumsub WebSDK path (real App Token / sandbox credentials).
  useEffect(() => {
    if (stubMode || mounted.current || !accessToken) {
      return;
    }
    mounted.current = true;
    emitWidgetEvent({ type: 'kyc_started' });

    const instance = snsWebSdk
      .init(accessToken, () => Promise.resolve(accessToken))
      .withConf({ lang: 'en' })
      .withOptions({ addViewportTag: false, adaptIframeHeight: true })
      .on('idCheck.onApplicantStatusChanged', (payload: { reviewStatus?: string }) => {
        if (payload.reviewStatus === 'completed') {
          onComplete();
        }
      })
      .build();

    instance.launch('#sumsub-container');
  }, [accessToken, onComplete, stubMode]);

  // Stub / demo path: wait for console “Approve KYC” (or webhook) to mark approved.
  useEffect(() => {
    if (!stubMode) {
      return;
    }
    emitWidgetEvent({ type: 'kyc_started' });

    let cancelled = false;
    const tick = async () => {
      try {
        const status = await api.getKycStatus();
        if (cancelled) {
          return;
        }
        if (status.status === 'approved') {
          setPolling(false);
          onComplete();
          return;
        }
        if (status.status === 'rejected') {
          setPolling(false);
          setError(status.rejection_reason ?? 'Identity verification was rejected.');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to check verification status');
        }
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [api, onComplete, stubMode]);

  if (stubMode) {
    return (
      <Card title="Verify your identity">
        <Alert variant="info">
          Sandbox mode: Sumsub is stubbed (no live App Token). Use{' '}
          <strong>Approve KYC (Sumsub)</strong> in the demo console to continue — or wait if a
          webhook already fired.
        </Alert>
        {polling && <p className="echo-muted">Waiting for KYC approval…</p>}
        {error && <Alert variant="error">{error}</Alert>}
        <Button variant="secondary" onClick={() => void onComplete()}>
          Refresh status
        </Button>
      </Card>
    );
  }

  return (
    <Card title="Verify your identity">
      <Alert variant="info">
        Complete identity verification to continue. Large-ticket conversions require compliance review.
      </Alert>
      <div id="sumsub-container" />
    </Card>
  );
}
