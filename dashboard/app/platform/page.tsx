'use client';

import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { FinanceHomeCard } from '@/components/native/finance/FinanceHomeCard';
import { AccountSummaryCard } from '@/components/native/AccountSummaryCard';
import { ActivityList } from '@/components/native/ActivityList';
import { AccountBreakdown } from '@/components/native/HoldingsTable';
import { formatMoney } from '@/components/native/MoneyHero';
import { QuickActions, ReadinessMeter } from '@/components/native/PaymentHome';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PageHeader } from '@/components/native/PageHeader';
import { StatusDrawer, isInFlightStatus } from '@/components/native/StatusDrawer';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { AccountMixDonut, type AccountMixSlice } from '@/components/system/HoldingsDonut';
import { MovementChart } from '@/components/system/MovementChart';
import { CardSkeleton, QueryState } from '@/components/system/QueryState';
import { decimalToChartNumber } from '@/lib/forms/amount';
import {
  type PlatformActivityItem,
} from '@/lib/platformApi';
import { capabilityDecision, firstDenialMessage } from '@/lib/account-capabilities';
import {
  inProgressAccountAmount,
  portalActivityTitle,
  SETTLEMENT_SENTENCE,
  stableAccountAmount,
} from '@/lib/portal-language';
import {
  usePlatformActivity,
  usePlatformBalances,
  usePlatformConnections,
} from '@/lib/query/hooks';
import { preferAccountWallet } from '@/lib/wallets';

const AVAILABLE_COLOR = '#5D57E0';
const IN_PROGRESS_COLOR = '#F59E0B';
const NAMED_COLOR = '#8FA3E8';

export default function PlatformHomePage() {
  const { activeAccount, session, capabilities } = usePlatform();
  const { openFunds, openCashOut, openAddMoney } = useNativeUi();
  const activityQuery = usePlatformActivity();
  const balancesQuery = usePlatformBalances();
  const connectionsQuery = usePlatformConnections();
  const [selected, setSelected] = useState<PlatformActivityItem | null>(null);

  const activity = activityQuery.data?.items ?? [];
  const named = session?.named_account ?? null;
  const wallet = preferAccountWallet(session?.wallets ?? []);
  const kycOk = session?.kyc.status === 'approved';
  const walletDecision = capabilityDecision(capabilities, 'wallet.transfer');
  const setupPaymentDecision = capabilityDecision(capabilities, 'setup.fiat_provider');
  const moneyDisabled = !setupPaymentDecision.allowed;
  const sendDisabled = !walletDecision.allowed;

  const holdings = balancesQuery.data?.balances ?? [];
  const available = stableAccountAmount(holdings);
  const inProgress = inProgressAccountAmount(activity);
  const namedAmount =
    named?.available_balance != null && named.available_balance !== ''
      ? named.available_balance
      : null;
  const namedCurrency = named?.currency ?? 'USD';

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
  sendReason = firstDenialMessage(walletDecision) ?? undefined;

  const readiness = !walletDecision.allowed
    ? {
        tone: 'warning' as const,
        label: 'Wallet setup in progress',
        detail: firstDenialMessage(walletDecision) ?? 'Finish wallet eligibility checks.',
        href: '/platform/verification',
        actionLabel: 'Open Business',
      }
    : !kycOk
      ? {
          tone: 'warning' as const,
          label: 'Verification needed',
          detail: 'Finish business setup so you can pay and collect.',
          href: '/platform/verification',
          actionLabel: 'Continue',
        }
      : !railReady && !wallet
        ? {
            tone: 'warning' as const,
            label: 'Payment method needed',
            detail: 'Open a payment method before the first payment.',
            href: '/platform/corridors',
            actionLabel: 'View payments',
          }
        : null;

  const bars = [
    {
      label: 'Available',
      value: formatMoney(available, 'USD'),
      filled: available != null,
      color: AVAILABLE_COLOR,
    },
    {
      label: 'In progress',
      value:
        inProgress != null
          ? formatMoney(inProgress, 'USD')
          : inFlight.length > 0
            ? `${inFlight.length} ${inFlight.length === 1 ? 'payment' : 'payments'}`
            : '—',
      filled: inProgress != null || inFlight.length > 0,
      color: IN_PROGRESS_COLOR,
    },
    ...(namedAmount
      ? [
          {
            label: 'Named account',
            value: formatMoney(namedAmount, namedCurrency),
            filled: true,
            color: NAMED_COLOR,
          },
        ]
      : []),
  ];

  const slices: AccountMixSlice[] = [];
  const availableChart = available ? decimalToChartNumber(available) : null;
  if (availableChart != null && availableChart > 0 && available) {
    slices.push({
      id: 'available',
      label: 'Available',
      value: availableChart,
      display: formatMoney(available, 'USD'),
      color: AVAILABLE_COLOR,
    });
  }
  const progressChart = inProgress ? decimalToChartNumber(inProgress) : null;
  if (progressChart != null && progressChart > 0 && inProgress) {
    slices.push({
      id: 'progress',
      label: 'In progress',
      value: progressChart,
      display: formatMoney(inProgress, 'USD'),
      color: IN_PROGRESS_COLOR,
    });
  }
  const namedChart = namedAmount ? decimalToChartNumber(namedAmount.replace(/,/g, '')) : null;
  if (namedChart != null && namedChart > 0 && namedAmount) {
    slices.push({
      id: 'named',
      label: 'Named account',
      value: namedChart,
      display: formatMoney(namedAmount, namedCurrency),
      color: NAMED_COLOR,
    });
  }
  const showDonut = slices.length >= 2;
  const breakdownEmpty = available == null && inProgress == null && !namedAmount && inFlight.length === 0;

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Home"
        subtitle={
          activeAccount
            ? `${activeAccount.display_name} · ${activeAccount.type}`
            : 'Payments for this account'
        }
      />

      <PendingBusinessPanel />

      {readiness ? <ReadinessMeter {...readiness} /> : null}

      <QuickActions
        payDisabled={sendDisabled}
        moneyDisabled={moneyDisabled}
        receiveDisabled={!wallet}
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
        <AccountSummaryCard headlineAmount={available} bars={bars} />
        {showDonut ? (
          <AccountMixDonut slices={slices} />
        ) : (
          <Card sx={{ height: '100%' }}>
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
        )}
      </Box>

      <QueryState
        isPending={balancesQuery.isPending && holdings.length === 0}
        isError={balancesQuery.isError && holdings.length === 0}
        error={balancesQuery.error}
        onRetry={() => void balancesQuery.refetch()}
      >
        <AccountBreakdown
          empty={breakdownEmpty}
          rows={bars.map((bar) => ({ label: bar.label, value: bar.value }))}
          footer={
            <Stack spacing={0.5} sx={{ pt: 1.5 }}>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                In flight · {inFlight.length}
                {inFlight.length
                  ? ` · ${inFlight
                      .slice(0, 2)
                      .map((item) => portalActivityTitle(item))
                      .join(', ')}`
                  : ''}
              </Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                {namedAmount
                  ? `Named account · ${formatMoney(namedAmount, namedCurrency)} · ${named?.status ?? ''}`
                  : SETTLEMENT_SENTENCE}
              </Typography>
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
              label={`In progress · ${portalActivityTitle(item)}`}
              onClick={() => setSelected(item)}
              sx={{ cursor: 'pointer' }}
            />
          ))}
        </Stack>
      ) : null}

      {showDonut ? (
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
      ) : null}

      <FinanceHomeCard />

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
            emptyDescription="Pay, collect, or cash out to see the account here."
          >
            <ActivityList items={recent} onSelect={setSelected} />
          </QueryState>
        </CardContent>
      </Card>

      <StatusDrawer open={Boolean(selected)} onClose={() => setSelected(null)} item={selected} />
    </Stack>
  );
}
