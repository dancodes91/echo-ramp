'use client';

import { Alert, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { getBusinessApplication, type BusinessApplication } from '@/lib/platformApi';

export default function BusinessApplicationStatusPage() {
  const params = useParams<{ accountId: string }>();
  const { token, switchAccount } = usePlatform();
  const [application, setApplication] = useState<BusinessApplication | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !params.accountId) {
      return;
    }
    void switchAccount(params.accountId).catch(() => undefined);
    void getBusinessApplication(token, params.accountId)
      .then(setApplication)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not load application');
      });
  }, [params.accountId, switchAccount, token]);

  return (
    <Stack spacing={3}>
      <PendingBusinessPanel />
      <Card>
        <CardContent>
          <Stack spacing={2}>
            <Typography variant="h6">Business application</Typography>
            {application ? (
              <>
                <Stack direction="row" spacing={1}>
                  <Chip size="small" label={application.status.replaceAll('_', ' ')} />
                  <Chip size="small" label={`Partner · ${application.partner_status}`} />
                </Stack>
                <Typography><strong>Legal name</strong> · {application.legal_name}</Typography>
                <Typography><strong>Registration</strong> · {application.registration_number}</Typography>
                <Typography><strong>Country</strong> · {application.country}</Typography>
                <Typography><strong>Your role</strong> · {application.applicant_relationship}</Typography>
                <Typography color="text.secondary">
                  Associated-party completion is handled inside Sumsub. Rheza does not store director
                  or UBO documents locally.
                </Typography>
                {application.rejection_reason ? (
                  <Alert severity="error">{application.rejection_reason}</Alert>
                ) : null}
                {application.can_continue || application.can_retry ? (
                  <Button
                    component={Link}
                    href={`/platform/business/${application.account_id}/verify`}
                    variant="contained"
                  >
                    {application.can_retry ? 'Fix and resubmit' : 'Continue verification'}
                  </Button>
                ) : null}
              </>
            ) : null}
            {error ? <Alert severity="error">{error}</Alert> : null}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
