'use client';

import { Alert, Card, CardContent, Stack, Typography } from '@mui/material';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { BusinessKybSdk } from '@/components/native/BusinessKybSdk';
import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  getBusinessKybToken,
  type BusinessApplication,
} from '@/lib/platformApi';

export default function BusinessVerifyPage() {
  const params = useParams<{ accountId: string }>();
  const router = useRouter();
  const { token, switchAccount } = usePlatform();
  const [application, setApplication] = useState<BusinessApplication | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !params.accountId) {
      return;
    }
    void switchAccount(params.accountId).catch(() => undefined);
    void getBusinessKybToken(token, params.accountId)
      .then(setApplication)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not start verification');
      });
  }, [params.accountId, switchAccount, token]);

  const onStatus = useCallback(
    (next: BusinessApplication) => {
      setApplication(next);
      if (['pending', 'awaiting_user', 'partner_review', 'sumsub_approved', 'approved', 'rejected'].includes(next.status)) {
        router.replace(`/platform/business/${next.account_id}`);
      }
    },
    [router],
  );

  return (
    <Card>
      <CardContent>
        <Stack spacing={2}>
          <Typography variant="h6">Verify your business</Typography>
          <Typography color="text.secondary">
            Sumsub collects company records, documents, and nested director/UBO checks. Rheza does not
            duplicate those files.
          </Typography>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {token && application?.external_token ? (
            <BusinessKybSdk
              clientToken={token}
              accountId={params.accountId}
              accessToken={application.external_token}
              onStatus={onStatus}
            />
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}
