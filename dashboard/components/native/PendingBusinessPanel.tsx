'use client';

import { Alert, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import { firstDenialMessage } from '@/lib/account-capabilities';
import {
  getBusinessApplication,
  isPendingBusinessAccount,
  type BusinessApplication,
} from '@/lib/platformApi';

function statusCopy(application: BusinessApplication): string {
  switch (application.status) {
    case 'collecting':
    case 'submitted':
      return 'Continue verification to submit company documents and associated parties.';
    case 'pending':
      return 'Company verification is in review.';
    case 'awaiting_user':
      return 'Directors or beneficial owners still need to complete identity checks.';
    case 'on_hold':
      return 'Verification is on hold. Check your application for requested information.';
    case 'retry_required':
      return 'Additional information is required. Fix the flagged items and resubmit.';
    case 'sumsub_approved':
    case 'partner_review':
      return 'Company verification passed. Submit the Rheza business pack once; each payment provider is approved separately.';
    case 'rejected':
      return application.rejection_reason ?? 'This business application was not approved.';
    default:
      return 'Complete business setup to become eligible for wallet features. Fiat access is approved separately by each provider.';
  }
}

export function PendingBusinessPanel() {
  const { token, activeAccount, capabilities } = usePlatform();
  const [application, setApplication] = useState<BusinessApplication | null>(null);

  useEffect(() => {
    if (!token || !activeAccount || !isPendingBusinessAccount(activeAccount)) {
      setApplication(null);
      return;
    }
    void getBusinessApplication(token, activeAccount.account_id)
      .then(setApplication)
      .catch(() => setApplication(null));
  }, [token, activeAccount]);

  if (!activeAccount || !isPendingBusinessAccount(activeAccount)) {
    return null;
  }

  const status = application?.status ?? 'pending';
  const href = application?.can_retry
    ? `/platform/business/${activeAccount.account_id}/verify`
    : application?.can_continue
      ? `/platform/business/${activeAccount.account_id}/verify`
      : `/platform/business/${activeAccount.account_id}`;
  const eligibility = capabilities?.eligibility;
  const wallet = eligibility?.wallet;
  const readinessRows = [
    {
      id: 'identity',
      label: 'Personal identity',
      status: eligibility?.personal_identity_capture.status ?? 'not_started',
      detail: 'Identity capture is separate from company and provider approval.',
    },
    {
      id: 'pack',
      label: 'Rheza business pack',
      status: eligibility?.echo_kyb_pack.status ?? 'draft',
      detail: 'Company information collected once for reuse where providers allow it.',
    },
    {
      id: 'sanctions',
      label: 'Sanctions screening',
      status: eligibility?.sanctions ?? 'unknown',
      detail: 'This must clear independently before wallet payments are enabled.',
    },
    {
      id: 'wallet',
      label: 'Wallet eligibility',
      status: wallet?.allowed ? 'active' : 'pending',
      detail: wallet ? firstDenialMessage(wallet) ?? 'Wallet payments are enabled.' : 'Checking wallet eligibility.',
    },
    {
      id: 'quorum',
      label: 'Privy business quorum',
      status: eligibility?.privy_business_quorum.status ?? 'not_started',
      detail:
        eligibility?.privy_business_quorum.status === 'active'
          ? 'Business signing quorum is ready.'
          : `${eligibility?.privy_business_quorum.available_members ?? 0} of ${eligibility?.privy_business_quorum.required_members ?? 2} linked administrators available. Team invitations are not included.`,
    },
  ];

  return (
    <Card>
      <CardContent>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="h6">Business onboarding</Typography>
            <Chip size="small" label={status.replaceAll('_', ' ')} color="warning" />
          </Stack>
          <Alert severity={status === 'rejected' ? 'error' : 'info'}>
            {application
              ? statusCopy(application)
              : 'Complete business setup for wallet eligibility. Payment providers approve fiat access separately.'}
          </Alert>
          <Stack spacing={1.25}>
            {readinessRows.map((row) => (
              <Stack
                key={row.id}
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                justifyContent="space-between"
                alignItems={{ sm: 'center' }}
              >
                <Stack spacing={0.25}>
                  <Typography sx={{ fontWeight: 650, fontSize: '0.9rem' }}>{row.label}</Typography>
                  <Typography color="text.secondary" sx={{ fontSize: '0.78rem' }}>
                    {row.detail}
                  </Typography>
                </Stack>
                <LiveStatusChip status={row.status} />
              </Stack>
            ))}
            {(capabilities?.providers ?? []).flatMap((provider) =>
              provider.capabilities
                .filter((item) => item.capability === 'fiat_in' || item.capability === 'fiat_out')
                .map((item) => (
                  <Stack
                    key={`${provider.provider}:${item.capability}`}
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1}
                    justifyContent="space-between"
                    alignItems={{ sm: 'center' }}
                  >
                    <Stack spacing={0.25}>
                      <Typography sx={{ fontWeight: 650, fontSize: '0.9rem' }}>
                        {provider.display_name} · {item.capability === 'fiat_in' ? 'Add money' : 'Cash out'}
                      </Typography>
                      <Typography color="text.secondary" sx={{ fontSize: '0.78rem' }}>
                        This provider controls only this payment connection.
                      </Typography>
                    </Stack>
                    <LiveStatusChip status={item.status} />
                  </Stack>
                )),
            )}
          </Stack>
          <Button component={Link} href={href} variant="contained">
            {application?.can_retry ? 'Fix and resubmit' : application?.can_continue ? 'Continue verification' : 'View status'}
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
