'use client';

import BusinessIcon from '@mui/icons-material/Business';
import PersonIcon from '@mui/icons-material/Person';
import { Box, Card, CardContent, Chip, Stack, Typography } from '@mui/material';

import { usePlatform } from '@/components/platform/PlatformProvider';

export default function AccessPage() {
  const { accounts, activeAccount, switchAccount } = usePlatform();

  return (
    <Stack spacing={2}>
      <Typography variant="h6">Accounts you can access</Typography>
      <Typography color="text.secondary">
        Your personal Echo account is always yours. Corporate accounts are granted by the
        integrator — this app does not send invitations.
      </Typography>
      {accounts.map((account) => {
        const active = account.account_id === activeAccount?.account_id;
        const business = account.type.toLowerCase() === 'business';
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
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Stack direction="row" spacing={1.5} alignItems="center">
                  {business ? <BusinessIcon /> : <PersonIcon />}
                  <Box>
                    <Typography sx={{ fontWeight: 700 }}>{account.display_name}</Typography>
                    <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                      {account.type} · {account.status}
                    </Typography>
                  </Box>
                </Stack>
                <Stack direction="row" spacing={1}>
                  <Chip size="small" label={account.role} />
                  {active ? <Chip size="small" color="primary" label="Active" /> : null}
                </Stack>
              </Stack>
            </CardContent>
          </Card>
        );
      })}
    </Stack>
  );
}
