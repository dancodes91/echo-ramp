import { useEffect, useRef } from 'react';
import snsWebSdk from '@sumsub/websdk';

import { Alert, Card } from '../components/ui.js';
import { emitWidgetEvent } from '../bridge/post-message.js';

interface KycScreenProps {
  accessToken: string;
  onComplete: () => void;
}

export function KycScreen({ accessToken, onComplete }: KycScreenProps) {
  const mounted = useRef(false);

  useEffect(() => {
    if (mounted.current || !accessToken) {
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
  }, [accessToken, onComplete]);

  return (
    <Card title="Verify your identity">
      <Alert variant="info">
        Complete identity verification to continue. Large-ticket conversions require compliance review.
      </Alert>
      <div id="sumsub-container" />
    </Card>
  );
}
