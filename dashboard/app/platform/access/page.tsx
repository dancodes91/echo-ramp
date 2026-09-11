'use client';

import BusinessIcon from '@mui/icons-material/Business';
import PersonIcon from '@mui/icons-material/Person';
import { Alert, Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';

import { PageHeader } from '@/components/native/PageHeader';
import { usePlatform } from '@/components/platform/PlatformProvider';

const ROLE_COPY: Record<string, string> = {
  owner: 'Full control — send, cash out, and manage access (invites coming later).',
  admin: 'Can move money and manage day-to-day operations.',
  viewer: 'Read-only. Cannot send or cash out.',
};

export default function AccessPage() {
  const { accounts, activeAccount, switchAccount, session } = usePlatform();
  const kycOk = session?.kyc.status === 'approved';

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Accounts"
        subtitle="Personal and business accounts you can open. Switch anytime from the top bar."
        actions={
          <Button
            component={Link}
            href={kycOk ? '/platform/business/apply' : '/platform/verification'}
            variant="contained"
          >
            Apply for Business
          </Button>
        }
      />

      <Alert severity="info">
        Roles: <strong>owner</strong> and <strong>admin</strong> can move money;{' '}
        <strong>viewer</strong> is read-only. Invitation emails are not in this phase — access is
        granted by the integrator for now.
      </Alert>

      {accounts.map((account) => {
        const active = account.account_id === activeAccount?.account_id;
        const business = account.type.toLowerCase() === 'business';
        const pending = account.status !== 'active';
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
                    {pending && business ? (
                      <Button
                        component={Link}
                        href={`/platform/business/${account.account_id}`}
                        size="small"
                        sx={{ mt: 1 }}
                        onClick={(event) => event.stopPropagation()}
                      >
                        View KYB status
                      </Button>
                    ) : null}
                  </Box>
                </Stack>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap justifyContent="flex-end">
                  <Chip size="small" label={account.role} />
                  {pending ? <Chip size="small" color="warning" label="Locked" /> : null}
                  {active ? <Chip size="small" color="primary" label="Selected" /> : null}
                </Stack>
              </Stack>
            </CardContent>
          </Card>
        );
      })}
    </Stack>
  );
}
