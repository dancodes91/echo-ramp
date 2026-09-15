'use client';

import { Alert, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  getBusinessApplication,
  isPendingBusinessAccount,
  type BusinessApplication,
} from '@/lib/platformApi';

const STEPS = [
  { id: 'collecting', label: 'Company details' },
  { id: 'verification', label: 'Company verification' },
  { id: 'parties', label: 'Directors and UBOs' },
  { id: 'partner', label: 'Partner review' },
  { id: 'approved', label: 'Account unlocked' },
];

function stepIndex(status: string): number {
  switch (status) {
    case 'collecting':
      return 0;
    case 'submitted':
    case 'pending':
    case 'on_hold':
    case 'retry_required':
      return 1;
    case 'awaiting_user':
      return 2;
    case 'sumsub_approved':
    case 'partner_review':
      return 3;
    case 'approved':
      return 4;
    case 'rejected':
      return 3;
    default:
      return 1;
  }
}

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
      return 'Company verification passed. Rheza is waiting on partner programme approval before this account can move money.';
    case 'rejected':
      return application.rejection_reason ?? 'This business application was not approved.';
    default:
      return 'This business account is locked until onboarding is complete.';
  }
}

export function PendingBusinessPanel() {
  const { token, activeAccount } = usePlatform();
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
  const current = stepIndex(status);
  const href = application?.can_retry
    ? `/platform/business/${activeAccount.account_id}/verify`
    : application?.can_continue
      ? `/platform/business/${activeAccount.account_id}/verify`
      : `/platform/business/${activeAccount.account_id}`;

  return (
    <Card>
      <CardContent>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="h6">Business onboarding</Typography>
            <Chip size="small" label={status.replaceAll('_', ' ')} color="warning" />
          </Stack>
          <Alert severity={status === 'rejected' ? 'error' : 'info'}>
            {application ? statusCopy(application) : 'This account is locked until verification and partner approval finish.'}
          </Alert>
          <Stack spacing={1}>
            {STEPS.map((step, index) => (
              <Typography
                key={step.id}
                sx={{
                  fontSize: '0.9rem',
                  fontWeight: index === current ? 700 : 500,
                  color: index <= current ? 'text.primary' : 'text.secondary',
                }}
              >
                {index < current ? '✓' : index === current ? '→' : '○'} {step.label}
              </Typography>
            ))}
          </Stack>
          <Button component={Link} href={href} variant="contained">
            {application?.can_retry ? 'Fix and resubmit' : application?.can_continue ? 'Continue verification' : 'View status'}
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
