'use client';

import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { ActivityList } from '@/components/native/ActivityList';
import { TokenWithChainIcon } from '@/components/native/CryptoIcons';
import { MoneyHero, formatMoney } from '@/components/native/MoneyHero';
import { MetricTile, QuickActions, ReadinessMeter } from '@/components/native/PaymentHome';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PageHeader } from '@/components/native/PageHeader';
import { StatusDrawer, isInFlightStatus } from '@/components/native/StatusDrawer';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { MovementChart } from '@/components/system/MovementChart';
import { QueryState } from '@/components/system/QueryState';
import { formatBaseUnits } from '@/lib/forms/amount';
import {
  isPendingBusinessAccount,
  shortAddress,
  type PlatformActivityItem,
} from '@/lib/platformApi';
import {
  usePlatformActivity,
  usePlatformBalances,
  usePlatformConnections,
  useSettlementDestination,
} from '@/lib/query/hooks';
import { preferAccountWallet, isEvmChain } from '@/lib/wallets';
import { echoCaip2 } from '@/lib/privy';

export default function PlatformHomePage() {
  const { activeAccount, session, canMoveMoney } = usePlatform();
  const { openFunds, openAddMoney, openCashOut } = useNativeUi();
  const activityQuery = usePlatformActivity();
  const balancesQuery = usePlatformBalances();
  const connectionsQuery = usePlatformConnections();
  const settlementQuery = useSettlementDestination();
  const [selected, setSelected] = useState<PlatformActivityItem | null>(null);

  const activity = activityQuery.data?.items ?? [];
  const named = session?.named_account ?? null;
  const wallet = preferAccountWallet(session?.wallets ?? []);
  const kycOk = session?.kyc.status === 'approved';
  const locked = isPendingBusinessAccount(activeAccount);
  const moneyDisabled = locked || !kycOk;
  const sendDisabled = !canMoveMoney || locked;

  const usdc = (balancesQuery.data?.balances ?? []).find((row) => row.asset === 'USDC');
  const cryptoAmount = usdc ? formatBaseUnits(usdc.amount, usdc.decimals) : null;
  const dest = settlementQuery.data;

  const inFlight = useMemo(
    () =>
      activity.filter(
        (item) =>
          (item.kind === 'transfer' ||
            item.kind === 'order' ||
            item.kind === 'rail_order' ||
            item.kind === 'wallet_action') &&
          isInFlightStatus(item.status),
      ),
    [activity],
  );

  const recent = activity.slice(0, 5);
  const last = activity[0];
  const railReady = (connectionsQuery.data?.connections ?? []).some(
    (row) =>
      row.status === 'active' ||
      row.verification_status === 'approved' ||
      row.verification_status === 'connected',
  );

  let sendReason: string | undefined;
  if (locked) {
    sendReason = 'Business account is locked until KYB and partner approval finish.';
  } else if (!canMoveMoney) {
    sendReason = 'Send requires an owner or admin role.';
  }

  const readiness = locked
    ? {
        tone: 'error' as const,
        label: 'Account locked',
        detail: 'Business KYB and partner approval must finish before you can move money.',
        href: '/platform/verification',
        actionLabel: 'Open Business',
      }
    : !kycOk
      ? {
          tone: 'warning' as const,
          label: 'Verification needed',
          detail: 'Complete identity so you can pay, collect, and open a USD account.',
          href: '/platform/verification',
          actionLabel: 'Continue',
        }
      : !railReady && !wallet
        ? {
            tone: 'warning' as const,
            label: 'Rail pending',
            detail: 'Create a wallet or connect a corridor before the first payment.',
            href: '/platform/corridors',
            actionLabel: 'View corridors',
          }
        : {
            tone: 'success' as const,
            label: 'Ready to pay',
            detail: dest?.destination_address
              ? 'Settlement destination is locked for on-ramp. Off-ramp still uses your Privy wallet.'
              : 'USDC on Base settles to your Rheza wallet unless a host destination is locked.',
          };

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Home"
        subtitle={
          activeAccount
            ? `${activeAccount.display_name} · ${activeAccount.type}`
            : 'Cross-border payments for this account'
        }
      />

      <PendingBusinessPanel />

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.15fr) minmax(0, 1fr)' },
          gap: 2,
          alignItems: 'stretch',
        }}
      >
        <ReadinessMeter {...readiness} />

        <MoneyHero
          label={wallet ? `Wallet · ${shortAddress(wallet.address, 6)}` : 'Wallet'}
          amount={cryptoAmount}
          currency={usdc?.asset ?? (wallet && isEvmChain(wallet.chain) ? 'USDC' : 'USDC')}
          icon={
            <TokenWithChainIcon
              asset={usdc?.asset ?? 'USDC'}
              chain={wallet?.chain ?? echoCaip2()}
              size={28}
              chainSize={14}
            />
          }
          subtitle={
            wallet
              ? `${isEvmChain(wallet.chain) ? 'USDC on Base' : wallet.chain}`
              : 'Create a Rheza wallet to hold USDC'
          }
        />
      </Box>

      <QuickActions
        payDisabled={sendDisabled}
        moneyDisabled={moneyDisabled}
        receiveDisabled={locked || !wallet}
        onCollect={() => openAddMoney()}
        onCashOut={() => openCashOut()}
        onReceive={() => openFunds('receive')}
      />
      {sendReason ? (
        <Typography color="text.secondary">{sendReason}</Typography>
      ) : null}

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(4, minmax(0, 1fr))' },
          gap: 2,
        }}
      >
        <MetricTile
          label="Cash"
          value={named ? formatMoney(named.available_balance, named.currency ?? 'USD') : '—'}
          hint={named ? `Rheza USD · ${named.status}` : 'Opens when you add money'}
        />
        <MetricTile
          label="In flight"
          value={String(inFlight.length)}
          hint={inFlight.length ? 'Live corridor and wallet moves' : 'No open payments'}
        />
        <MetricTile
          label="Settlement"
          value={dest?.destination_address ? shortAddress(dest.destination_address, 6) : 'Privy wallet'}
          hint={dest?.locked ? 'On-ramp destination locked' : 'Host can lock a Base USDC address'}
        />
        <MetricTile
          label="Last activity"
          value={last ? last.title : '—'}
          hint={last ? new Date(last.created_at).toLocaleString() : 'Nothing yet'}
        />
      </Box>

      {inFlight.length > 0 ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {inFlight.slice(0, 3).map((item) => (
            <Chip
              key={item.id}
              color="warning"
              label={`In progress · ${item.title}`}
              onClick={() => setSelected(item)}
              sx={{ cursor: 'pointer' }}
            />
          ))}
        </Stack>
      ) : null}

      <Card>
        <CardContent>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Payment volume
          </Typography>
          <QueryState
            isPending={activityQuery.isPending}
            isError={activityQuery.isError}
            error={activityQuery.error}
            onRetry={() => void activityQuery.refetch()}
            skeleton={<Typography color="text.secondary">Loading chart…</Typography>}
          >
            <MovementChart items={activity} />
          </QueryState>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6">Recent activity</Typography>
            <Button component={Link} href="/platform/activity" variant="text">
              View all
            </Button>
          </Stack>
          <QueryState
            isPending={activityQuery.isPending}
            isError={activityQuery.isError}
            error={activityQuery.error}
            onRetry={() => void activityQuery.refetch()}
            isEmpty={recent.length === 0}
            emptyTitle="No activity yet"
            emptyDescription="Pay, collect, or cash out to see a ledger here."
          >
            <ActivityList items={recent} onSelect={setSelected} />
          </QueryState>
        </CardContent>
      </Card>

      <StatusDrawer open={Boolean(selected)} onClose={() => setSelected(null)} item={selected} />
    </Stack>
  );
}
