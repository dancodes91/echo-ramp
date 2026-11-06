'use client';

import BusinessIcon from '@mui/icons-material/Business';
import PersonIcon from '@mui/icons-material/Person';
import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { PageHeader } from '@/components/native/PageHeader';
import { TreasurySafePanel } from '@/components/platform/TreasurySafePanel';
import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  financialEligibilityLabel,
  rhezaStanding,
  verificationLabel,
} from '@/lib/business-standing';
import { getBusinessApplication, type PlatformAccount } from '@/lib/platformApi';

const ROLE_COPY: Record<string, string> = {
  owner: 'Owner of this account.',
  admin: 'Admin of this account.',
  viewer: 'Can view this account.',
};

function BusinessStanding({ account, token }: { account: PlatformAccount; token: string | null }) {
  const [kybStatus, setKybStatus] = useState<string | null | undefined>(undefined);
  const business = account.type.toLowerCase() === 'business';

  useEffect(() => {
    if (!token || !business) {
      setKybStatus(null);
      return;
    }
    let cancelled = false;
    void getBusinessApplication(token, account.account_id)
      .then((application) => {
        if (!cancelled) {
          setKybStatus(application.status);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setKybStatus(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [account.account_id, business, token]);

  if (!business || kybStatus === undefined) {
    return null;
  }
  const standing = rhezaStanding(account.status, kybStatus);
  return (
    <Stack spacing={1} sx={{ mt: 1.5 }}>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Chip size="small" label={verificationLabel(standing.verification)} />
        <Chip size="small" label={financialEligibilityLabel(standing.financialAccess)} />
      </Stack>
      <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
        {standing.verification === 'unverified'
          ? 'Workspace access is available. Company verification is still pending. Signing commercial terms waits for KYB.'
          : 'Company verification is complete. Commercial terms can be signed by an authorized representative.'}
        {' '}
        {standing.financialAccess === 'eligible'
          ? 'Rheza financial eligibility is met. N3XT, Lydiam, and live escrow stay separate and are not enabled by this status.'
          : 'Rheza financial eligibility is unavailable, so new Safe and escrow actions stay closed. This is not a statement about N3XT or Lydiam.'}
      </Typography>
    </Stack>
  );
}

export default function AccessPage() {
  const { accounts, activeAccount, capabilities, switchAccount, token } = usePlatform();
  const identityApproved = capabilities?.eligibility.personal_identity_capture.status === 'approved';

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Business"
        subtitle="Choose the account you are viewing, or start a business application."
        actions={
          <Button
            component={Link}
            href={identityApproved ? '/platform/business/apply' : '/platform/you'}
            variant="contained"
          >
            Create business
          </Button>
        }
      />

      {identityApproved ? (
        <Callout tone="info" title="Business accounts">
          Personal identity is verified. A pending business can be selected for workspaces, invitations, messages, documents, and draft terms. Company verification is required before commercial terms can be signed. Rheza financial eligibility is separate from N3XT, Lydiam, and live escrow.
        </Callout>
      ) : (
        <Callout
          tone="warning"
          title="Person verification is required"
          action={
            <Button component={Link} href="/platform/you" variant="outlined">
              Continue verification
            </Button>
          }
        >
          Complete personal identity verification before applying for a business account.
        </Callout>
      )}

      {accounts.map((account) => {
        const active = account.account_id === activeAccount?.account_id;
        const business = account.type.toLowerCase() === 'business';
        const pending = account.status !== 'active';
        const pendingBusiness = business && pending;
        const roleHelp = ROLE_COPY[account.role.toLowerCase()] ?? 'Account access role.';
        return (
          <Card
            key={account.account_id}
            onClick={() => {
              if (!active) {
                void switchAccount(account.account_id);
              }
            }}
            sx={{
              cursor: active ? 'default' : 'pointer',
              outline: active ? '1px solid' : 'none',
              outlineColor: 'primary.main',
            }}
          >
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
                <Stack direction="row" spacing={1.5} alignItems="flex-start">
                  {business ? <BusinessIcon sx={{ mt: 0.25 }} /> : <PersonIcon sx={{ mt: 0.25 }} />}
                  <Box>
                    <Typography sx={{ fontWeight: 700 }}>{account.display_name}</Typography>
                    <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                      {account.type} · {account.status}
                    </Typography>
                    <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.75 }}>
                      {roleHelp}
                    </Typography>
                  </Box>
                </Stack>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap justifyContent="flex-end">
                  <Chip size="small" label={account.role} />
                  {active ? <Chip size="small" color="primary" label="Selected" /> : null}
                </Stack>
              </Stack>
              <BusinessStanding account={account} token={token} />
              {pendingBusiness ? (
                <Button
                  component={Link}
                  href={`/platform/business/${account.account_id}`}
                  variant="outlined"
                  sx={{ mt: 1.5 }}
                  onClick={(event) => event.stopPropagation()}
                >
                  Continue application
                </Button>
              ) : null}
            </CardContent>
          </Card>
        );
      })}
      <TreasurySafePanel />
    </Stack>
  );
}
