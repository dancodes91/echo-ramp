'use client';

import BusinessIcon from '@mui/icons-material/Business';
import PersonIcon from '@mui/icons-material/Person';
import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';

import { usePlatform } from '@/components/platform/PlatformProvider';

export default function AccessPage() {
  const { accounts, activeAccount, switchAccount, session } = usePlatform();
  const kycOk = session?.kyc.status === 'approved';

  return (
    <Stack spacing={2}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="h6">Accounts you can access</Typography>
        <Button
          component={Link}
          href={kycOk ? '/platform/business/apply' : '/platform/you'}
          variant="contained"
        >
          Apply for Business
        </Button>
      </Stack>
      <Typography color="text.secondary">
        Personal accounts are always yours. Apply for a business and it appears here immediately as
        pending. Money features stay locked until Sumsub and partner approval both complete.
      </Typography>
      {accounts.map((account) => {
        const active = account.account_id === activeAccount?.account_id;
        const business = account.type.toLowerCase() === 'business';
        const pending = account.status !== 'active';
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
