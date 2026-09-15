'use client';

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  Typography,
} from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

import { ConnectBankButton } from '@/components/native/ConnectBankButton';
import { RailPicker } from '@/components/native/RailPicker';
import { DetailCopyRow, DetailSheet } from '@/components/native/DetailSheet';
import { EmptyState, MoneyHero } from '@/components/native/MoneyHero';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { useNativeUi } from '@/components/native/NativeUiContext';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { QueryState } from '@/components/system/QueryState';
import { isPendingBusinessAccount } from '@/lib/platformApi';
import { usePlatformBankLinks } from '@/lib/query/hooks';

export default function CashPage() {
  const { token, session, activeAccount, refresh } = usePlatform();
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
        subtitle="Rheza USD account, deposit details, and payout banks"
        actions={
          <>
            <Button
              variant="contained"
              onClick={() => openAddMoney()}
              disabled={locked || !kycOk}
            >
              Add money
            </Button>
            <Button
              variant="outlined"
              onClick={() => openCashOut()}
              disabled={locked || !kycOk}
            >
              Cash out
            </Button>
          </>
        }
      />

      <PendingBusinessPanel />

      <Card>
        <CardContent>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Choose a rail
          </Typography>
          <RailPicker direction="onramp" />
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography variant="h6">Africa corridor</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                Honeycoin mobile money and bank rails into USDC on Base
              </Typography>
            </Box>
            <Button size="small" variant="outlined" component={Link} href="/platform/corridors?region=africa">
              Open corridor
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography variant="h6">LATAM corridor</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                Avenia PIX in Brazil to USDC on Base. Quotes last 15 seconds.
              </Typography>
            </Box>
            <Button size="small" variant="outlined" component={Link} href="/platform/corridors?region=brazil">
              Open corridor
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography variant="h6">India corridor</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                OnMeta UPI/IMPS to USDC on Base. UTR required after pay. Basic KYC limits apply.
              </Typography>
            </Box>
            <Button size="small" variant="outlined" component={Link} href="/platform/corridors?region=india">
              Open corridor
            </Button>
          </Stack>
        </CardContent>
      </Card>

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
            <>
              <Button size="small" variant="contained" onClick={() => setWireOpen(true)}>
                Deposit details
              </Button>
              <Button size="small" variant="text" component={Link} href="/platform/activity">
                Activity
              </Button>
            </>
          }
        />
      ) : (
        <Card>
          <CardContent>
            <EmptyState
              title="No USD account yet"
              description={
                kycOk
                  ? 'Add money to provision your Rheza USD virtual account. You can still connect a payout bank below.'
                  : 'Complete identity verification first, then add money to open your Rheza USD account.'
              }
              actionLabel={kycOk ? 'Add money' : 'Continue verification'}
              onAction={
                kycOk
                  ? () => openAddMoney()
                  : undefined
              }
              actionHref={kycOk ? undefined : '/platform/verification'}
            />
          </CardContent>
        </Card>
      )}

      {named ? (
        <Card>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="h6">Wire / deposit</Typography>
              <Button size="small" onClick={() => setWireOpen(true)}>
                Open sheet
              </Button>
            </Stack>
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mb: 2 }}>
              Pay into these details from your bank. Always include the payment reference.
            </Typography>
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
              <DetailCopyRow label="Provider" value={named.provider} />
            </Stack>
            <Alert severity="warning" sx={{ mt: 2 }}>
              Include the payment reference when you pay in. Missing it can delay or lose the
              deposit.
            </Alert>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Box>
              <Typography variant="h6">Payout banks</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                Destinations for cash-out once the programme is live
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
                    px: 2,
                    py: 1.5,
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
          <Alert severity="warning">
            Always include the payment reference so the deposit can be matched.
          </Alert>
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
