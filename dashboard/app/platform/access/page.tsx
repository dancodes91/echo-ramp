'use client';

import BusinessIcon from '@mui/icons-material/Business';
import PersonIcon from '@mui/icons-material/Person';
import { Box, Card, CardContent, Chip, Stack, Typography } from '@mui/material';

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
  const { accounts, activeAccount, switchAccount } = usePlatform();

  return (
    <Stack spacing={3}>
      <PageHeader title="Business" subtitle="Choose the account you are viewing." />

      <Callout tone="info" title="Accounts">
        The selected account is the one this walkthrough uses. Invitations are not part of this screen.
      </Callout>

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
      <TreasurySafePanel />
    </Stack>
  );
}
