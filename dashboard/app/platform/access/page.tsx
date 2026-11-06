'use client';

import BusinessIcon from '@mui/icons-material/Business';
import PersonIcon from '@mui/icons-material/Person';
import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';

import { Callout } from '@/components/native/Callout';
import { PageHeader } from '@/components/native/PageHeader';
import { TreasurySafePanel } from '@/components/platform/TreasurySafePanel';
import { usePlatform } from '@/components/platform/PlatformProvider';

const ROLE_COPY: Record<string, string> = {
  owner: 'Owner of this account.',
  admin: 'Admin of this account.',
  viewer: 'Can view this account.',
};

export default function AccessPage() {
  const { accounts, activeAccount, capabilities, switchAccount } = usePlatform();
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
          Personal identity is verified. Create a business, then complete business verification. An approved business can be selected here.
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
              if (pendingBusiness) {
                return;
              }
              if (!active) {
                void switchAccount(account.account_id);
              }
            }}
            sx={{
              cursor: pendingBusiness || active ? 'default' : 'pointer',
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
                  {pending ? <Chip size="small" color="warning" label="Pending" /> : null}
                  {active ? <Chip size="small" color="primary" label="Selected" /> : null}
                </Stack>
              </Stack>
              {pendingBusiness ? (
                <Button
                  component={Link}
                  href={`/platform/business/${account.account_id}`}
                  variant="outlined"
                  sx={{ mt: 1.5 }}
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
