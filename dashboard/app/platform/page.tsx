'use client';

import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { AccountSummaryCard } from '@/components/native/AccountSummaryCard';
import { ActivityList } from '@/components/native/ActivityList';
import { FilterChips } from '@/components/native/FilterChips';
import { HoldingsTable } from '@/components/native/HoldingsTable';
import { formatMoney } from '@/components/native/MoneyHero';
import { QuickActions, ReadinessMeter } from '@/components/native/PaymentHome';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PageHeader } from '@/components/native/PageHeader';
import { StatusDrawer, isInFlightStatus } from '@/components/native/StatusDrawer';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { HoldingsDonut } from '@/components/system/HoldingsDonut';
import { MovementChart } from '@/components/system/MovementChart';
import { CardSkeleton, QueryState } from '@/components/system/QueryState';
import { formatBaseUnits } from '@/lib/forms/amount';
import { chainCounts, filterHoldingsByChain, firstUsdc } from '@/lib/holdings';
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
import { preferAccountWallet } from '@/lib/wallets';

export default function PlatformHomePage() {
  const { activeAccount, session, canMoveMoney } = usePlatform();
  const { openFunds, openCashOut, openAddMoney } = useNativeUi();
  const activityQuery = usePlatformActivity();
  const balancesQuery = usePlatformBalances();
  const connectionsQuery = usePlatformConnections();
  const settlementQuery = useSettlementDestination();
  const [selected, setSelected] = useState<PlatformActivityItem | null>(null);
  const [chainFilter, setChainFilter] = useState<string>('all');

  const activity = activityQuery.data?.items ?? [];
  const named = session?.named_account ?? null;
  const wallet = preferAccountWallet(session?.wallets ?? []);
  const kycOk = session?.kyc.status === 'approved';
  const locked = isPendingBusinessAccount(activeAccount);
  const moneyDisabled = locked || !canMoveMoney;
  const sendDisabled = !canMoveMoney || locked;

  const holdings = balancesQuery.data?.balances ?? [];
  const usdc = firstUsdc(holdings);
  const cryptoAmount = usdc ? formatBaseUnits(usdc.amount, usdc.decimals) : null;
  const dest = settlementQuery.data;
  const visibleHoldings = useMemo(
    () => filterHoldingsByChain(holdings, chainFilter),
    [holdings, chainFilter],
  );
  const chains = useMemo(() => chainCounts(holdings), [holdings]);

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

  const chainOptions = [
    { id: 'all', label: `All (${holdings.length})` },
    ...chains.map((row) => ({ id: row.chain, label: `${row.label} (${row.count})` })),
  ];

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

      {readiness.tone !== 'success' ? <ReadinessMeter {...readiness} /> : null}

      <QuickActions
        payDisabled={sendDisabled}
        moneyDisabled={moneyDisabled}
        receiveDisabled={locked || !wallet}
        onAddMoney={() => openAddMoney()}
        onCashOut={() => openCashOut()}
        onReceive={() => openFunds('receive')}
      />
      {sendReason ? (
        <Typography color="text.secondary">{sendReason}</Typography>
      ) : null}

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.15fr) minmax(0, 1fr)' },
          gap: 2,
          alignItems: 'stretch',
        }}
      >
        <AccountSummaryCard
          headlineAmount={cryptoAmount}
          headlineCurrency="USDC"
          walletAmount={cryptoAmount}
          cashAmount={named?.available_balance ?? null}
          cashCurrency={named?.currency ?? 'USD'}
        />
        <HoldingsDonut holdings={visibleHoldings} />
      </Box>

      {holdings.length > 0 ? (
        <FilterChips value={chainFilter} options={chainOptions} onChange={setChainFilter} />
      ) : null}

      <QueryState
        isPending={balancesQuery.isPending && holdings.length === 0}
        isError={balancesQuery.isError && holdings.length === 0}
        error={balancesQuery.error}
        onRetry={() => void balancesQuery.refetch()}
        isEmpty={holdings.length === 0}
        emptyTitle="No balances yet"
        emptyDescription="Create a Rheza wallet. Tokens appear here once observed on-chain."
      >
        <HoldingsTable
          holdings={visibleHoldings}
          footer={
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              justifyContent="space-between"
              sx={{ pt: 1.5 }}
            >
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                In flight · {inFlight.length}
                {inFlight.length
                  ? ` · ${inFlight
                      .slice(0, 2)
                      .map((item) => item.title)
                      .join(', ')}`
                  : ''}
              </Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                Settlement ·{' '}
                {dest?.destination_address ? shortAddress(dest.destination_address, 6) : 'Privy wallet'}
              </Typography>
              {named ? (
                <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                  Cash · {formatMoney(named.available_balance, named.currency ?? 'USD')} · {named.status}
                </Typography>
              ) : null}
            </Stack>
          }
        />
      </QueryState>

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
            skeleton={<CardSkeleton rows={3} />}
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
