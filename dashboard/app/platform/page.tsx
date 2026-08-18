'use client';

import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ActivityList } from '@/components/native/ActivityList';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { isPendingBusinessAccount, listPlatformActivity, shortAddress, type PlatformActivityItem } from '@/lib/platformApi';

export default function PlatformHomePage() {
  const { token, activeAccount, session, canMoveMoney } = usePlatform();
  const { openFunds, openRamp } = useNativeUi();
  const [activity, setActivity] = useState<PlatformActivityItem[]>([]);

  useEffect(() => {
    if (!token) {
      return;
    }
    void listPlatformActivity(token).then((result) => setActivity(result.items.slice(0, 5)));
  }, [token, activeAccount?.account_id]);

  const named = session?.named_account ?? null;
  const wallet = session?.wallets[0] ?? null;
  const kycOk = session?.kyc.status === 'approved';
  const locked = isPendingBusinessAccount(activeAccount);

  return (
    <Stack spacing={3}>
      <PendingBusinessPanel />
      {!kycOk && !locked ? (
        <Alert
          severity="warning"
          action={
            <Button component={Link} href="/platform/you" color="inherit" size="small">
              Continue
            </Button>
          }
        >
          Complete identity verification to move money and open a USD account.
        </Alert>
      ) : null}

      <Box sx={{ display: 'flex', gap: 2, overflowX: 'auto', pb: 1 }}>
        <Card sx={{ minWidth: 320, flex: '0 0 340px' }}>
          <CardContent>
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 1 }}>
              <AccountBalanceIcon color="primary" />
              <Typography color="text.secondary">USD cash</Typography>
            </Stack>
            <Typography variant="h6">{named ? named.currency : 'USD'}</Typography>
            <Typography sx={{ fontFamily: 'ui-monospace, monospace', mt: 1 }}>
              {named ? named.account_identifier : 'Not opened yet'}
            </Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.5 }}>
              {named ? `Status · ${named.status}` : 'USD account opens when you add money.'}
            </Typography>
            <Button sx={{ mt: 2 }} variant="contained" onClick={openRamp} disabled={locked || !kycOk}>
              Add money
            </Button>
          </CardContent>
        </Card>
        <Card sx={{ minWidth: 320, flex: '0 0 340px' }}>
          <CardContent>
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 1 }}>
              <AccountBalanceWalletIcon color="primary" />
              <Typography color="text.secondary">RLUSD wallet</Typography>
            </Stack>
            <Typography variant="h6">XRPL</Typography>
            <Typography sx={{ fontFamily: 'ui-monospace, monospace', mt: 1 }}>
              {wallet ? shortAddress(wallet.address, 8) : 'No Echo wallet yet'}
            </Typography>
            <Button sx={{ mt: 2 }} variant="outlined" component={Link} href="/platform/crypto">
              {wallet ? 'View wallet' : 'Create Echo wallet'}
            </Button>
          </CardContent>
        </Card>
      </Box>

      <Stack direction="row" spacing={1}>
        <Button variant="contained" onClick={() => openFunds('receive')} disabled={locked}>
          Receive
        </Button>
        <Button variant="outlined" component={Link} href="/platform/move" disabled={!canMoveMoney || locked}>
          Send
        </Button>
        <Button variant="text" component={Link} href="/platform/cash">
          Cash
        </Button>
      </Stack>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6">Recent activity</Typography>
            <Button component={Link} href="/platform/activity" variant="text">
              View all
            </Button>
          </Stack>
          <ActivityList items={activity} />
        </CardContent>
      </Card>
    </Stack>
  );
}
