'use client';

import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { ConnectBankButton } from '@/components/native/ConnectBankButton';
import { DetailCopyRow, DetailSheet } from '@/components/native/DetailSheet';
import { EmptyState, MoneyHero } from '@/components/native/MoneyHero';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { QueryState } from '@/components/system/QueryState';
import { isPendingBusinessAccount } from '@/lib/platformApi';
import { usePlatformBankLinks } from '@/lib/query/hooks';

const CORRIDORS = [
  { href: '/platform/corridors?region=africa', title: 'Africa', body: 'Honeycoin · mobile money and bank' },
  { href: '/platform/corridors?region=brazil', title: 'Brazil', body: 'Avenia · PIX' },
  { href: '/platform/corridors?region=india', title: 'India', body: 'OnMeta · UPI / IMPS' },
];

export default function CashPage() {
  const { token, session, activeAccount, refresh, canMoveMoney } = usePlatform();
  const { openAddMoney, openCashOut } = useNativeUi();
  const [wireOpen, setWireOpen] = useState(false);
  const named = session?.named_account ?? null;
  const kycOk = session?.kyc.status === 'approved';
  const locked = isPendingBusinessAccount(activeAccount);
  const bankQuery = usePlatformBankLinks();
  const links = bankQuery.data?.bank_links ?? [];

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Cash"
        subtitle="USD account details and payout banks"
        actions={
          <>
            <Button variant="contained" onClick={() => openAddMoney()} disabled={locked || !canMoveMoney}>
              Add money
            </Button>
            <Button variant="outlined" onClick={() => openCashOut()} disabled={locked || !kycOk}>
              Cash out
            </Button>
          </>
        }
      />

      <PendingBusinessPanel />

      {named ? (
        <MoneyHero
          label={`${named.currency} available`}
          amount={named.available_balance}
          currency={named.currency}
          subtitle={
            named.pending_balance && named.pending_balance !== '0' && named.pending_balance !== '0.00'
              ? `${named.pending_balance} ${named.currency} pending · ${named.status}`
              : `Status · ${named.status}`
          }
          actions={
            <Button variant="contained" onClick={() => setWireOpen(true)}>
              Deposit details
            </Button>
          }
        />
      ) : (
        <EmptyState
          title="No USD account yet"
          description={
            kycOk
              ? 'Add money to provision your Rheza USD virtual account. You can still connect a payout bank below.'
              : 'Complete identity verification first, then add money to open your Rheza USD account.'
          }
          actionLabel={kycOk ? 'Add money' : 'Continue verification'}
          onAction={kycOk ? () => openAddMoney() : undefined}
          actionHref={kycOk ? undefined : '/platform/verification'}
        />
      )}

      <Box>
        <Typography sx={{ fontWeight: 700, mb: 1.25 }}>Corridors</Typography>
        <Stack spacing={1}>
          {CORRIDORS.map((row) => (
            <Box
              key={row.href}
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 2,
                px: 2.5,
                py: 2,
                borderRadius: 1,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.paper',
              }}
            >
              <Box>
                <Typography sx={{ fontWeight: 700 }}>{row.title}</Typography>
                <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                  {row.body}
                </Typography>
              </Box>
              <Button variant="outlined" component={Link} href={row.href}>
                Open
              </Button>
            </Box>
          ))}
        </Stack>
      </Box>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Box>
              <Typography sx={{ fontWeight: 700 }}>Payout banks</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                Destinations for cash out
              </Typography>
            </Box>
            {token ? (
              <ConnectBankButton
                token={token}
                onLinked={() => {
                  void refresh();
                  void bankQuery.refetch();
                }}
              />
            ) : null}
          </Stack>
          <QueryState
            isPending={bankQuery.isPending}
            isError={bankQuery.isError}
            error={bankQuery.error}
            onRetry={() => void bankQuery.refetch()}
            isEmpty={links.length === 0}
            emptyTitle="No bank connected"
            emptyDescription="You can still receive on your Rheza account details. Connect a bank when you are ready to cash out."
          >
            <Stack spacing={1.5}>
              {links.map((link) => (
                <Box
                  key={link.id}
                  sx={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    px: 2.5,
                    py: 2,
                    borderRadius: 2,
                    bgcolor: 'background.paperElevation',
                  }}
                >
                  <Box>
                    <Typography sx={{ fontWeight: 700 }}>
                      {link.institution_name ?? 'Linked bank'}
                    </Typography>
                    <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                      {link.masked_account_number ?? '••••'} · {link.provider}
                    </Typography>
                  </Box>
                  <Chip size="small" label={link.status} color="success" />
                </Box>
              ))}
            </Stack>
          </QueryState>
        </CardContent>
      </Card>

      <DetailSheet
        open={wireOpen}
        onClose={() => setWireOpen(false)}
        title="Deposit details"
        subtitle="Use these when wiring USD into Rheza"
        footer={
          <Callout tone="warning">
            Always include the payment reference so the deposit can be matched.
          </Callout>
        }
      >
        {named ? (
          <Stack spacing={0.5}>
            <DetailCopyRow
              label="Beneficiary"
              value={activeAccount?.display_name ?? 'Rheza account'}
            />
            <DetailCopyRow label="Account / IBAN" value={named.account_identifier} mono />
            {named.payment_reference ? (
              <DetailCopyRow label="Payment reference" value={named.payment_reference} mono />
            ) : null}
            <DetailCopyRow label="Currency" value={named.currency} />
            <DetailCopyRow label="Status" value={named.status} />
            <DetailCopyRow label="Provider" value={named.provider} />
          </Stack>
        ) : null}
      </DetailSheet>
    </Stack>
  );
}
