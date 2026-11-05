'use client';

import { Alert, Box, Button, Chip, Stack, Switch, Typography } from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

import { PageHeader } from '@/components/native/PageHeader';
import { PageSkeleton } from '@/components/system/QueryState';
import { formatDue } from '@/lib/finance/display';
import {
  DEAL_STATUS_LABEL,
  PHASE_LABEL,
  addCents,
  projectFinanceView,
  type FinanceView,
  type LedgerView,
} from '@/lib/finance/model';
import { useFinanceStore } from '@/lib/finance/use-finance';
import { formatUsdFromCents } from '@/lib/trades/model';

import { useFinancePreview } from './FinancePreview';
import { RequestFinanceDialog } from './RequestFinanceDialog';

function usd(cents: string): string {
  return `USD ${formatUsdFromCents(cents)}`;
}

export function FinanceHome() {
  const store = useFinanceStore();
  const { role, setRole } = useFinancePreview();
  const [requestOpen, setRequestOpen] = useState(false);

  if (store.book == null) {
    return <PageSkeleton />;
  }

  const view = projectFinanceView(store.book, role);

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Finance"
        subtitle="Sample book for review. Nothing is paid from this screen."
        actions={
          <>
            <Chip size="small" variant="outlined" label="Demonstration" />
            <Button variant="contained" onClick={() => setRequestOpen(true)}>
              Start
            </Button>
          </>
        }
      />
      {store.error ? (
        <Alert severity="error" onClose={store.clearError}>
          {store.error}
        </Alert>
      ) : null}
      <Box
        sx={{
          p: 1.5,
          borderRadius: '8px',
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
          <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600 }}>What the buyer sees</Typography>
          <Switch
            size="small"
            checked={role === 'buyer'}
            onChange={(event) => setRole(event.target.checked ? 'buyer' : 'supplier')}
            inputProps={{ 'aria-label': 'What the buyer sees' }}
          />
        </Stack>
        {role === 'buyer' ? (
          <Typography sx={{ pt: 0.5, fontSize: '0.75rem', color: 'text.secondary' }}>
            Showing the buyer side. Supplier draws stay on the supplier side.
          </Typography>
        ) : null}
      </Box>
      <Summary view={view} />
      {role === 'supplier' ? <BuyerLedgers ledgers={view.ledgers} /> : null}
      <Facilities view={view} ledgers={store.book.ledgers} />
      {role === 'buyer' ? <Payables view={view} /> : null}
      <RequestFinanceDialog
        open={requestOpen}
        mode={role}
        ledgers={projectFinanceView(store.book, 'supplier').ledgers}
        onClose={() => setRequestOpen(false)}
        onDraw={store.requestDraw}
        onApprove={store.approveInvoice}
      />
    </Stack>
  );
}

function Summary({ view }: { view: FinanceView }) {
  const cards =
    view.viewingAs === 'supplier' && view.supplierLimitCents && view.supplierInUseCents
      ? [
          { label: 'Collateral deposit', value: usd(view.collateralCents), detail: `Tier ${view.tier}` },
          {
            label: 'Supplier limit',
            value: usd(view.supplierLimitCents),
            detail: `${usd(view.supplierInUseCents)} drawn`,
          },
          {
            label: 'Buyer limit',
            value: usd(view.buyerLimitCents),
            detail: `${usd(view.buyerInUseCents)} to pay`,
          },
        ]
      : [
          { label: 'Collateral deposit', value: usd(view.collateralCents), detail: `Tier ${view.tier}` },
          {
            label: 'Buyer limit',
            value: usd(view.buyerLimitCents),
            detail: `${usd(view.buyerInUseCents)} to pay`,
          },
        ];

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: `repeat(${cards.length}, minmax(0, 1fr))` },
        gap: 1.5,
      }}
    >
      {cards.map((card) => (
        <Box
          key={card.label}
          sx={{
            p: 1.5,
            borderRadius: '8px',
            border: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.paper',
          }}
        >
          <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{card.label}</Typography>
          <Typography sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{card.value}</Typography>
          <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{card.detail}</Typography>
        </Box>
      ))}
    </Box>
  );
}

function BuyerLedgers({ ledgers }: { ledgers: LedgerView[] }) {
  return (
    <Stack spacing={1}>
      <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600 }}>Buyers</Typography>
      <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>
        Finance sits on the buyer, not on a single invoice. Available is a sample share of open invoices.
      </Typography>
      {ledgers.map((ledger) => (
        <Stack
          key={ledger.id}
          spacing={0.5}
          sx={{
            p: 1.5,
            borderRadius: '8px',
            border: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.paper',
          }}
        >
          <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={2}>
            <Typography sx={{ fontWeight: 600 }}>{ledger.buyerName}</Typography>
            {ledger.facilityId ? (
              <Button component={Link} href={`/platform/finance/${ledger.facilityId}`} size="small" variant="text">
                Open
              </Button>
            ) : (
              <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>Not financed</Typography>
            )}
          </Stack>
          <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
            Open invoices {usd(ledger.openInvoiceCents)} · Available {usd(ledger.availableCents)} · Funded{' '}
            {usd(ledger.fundedCents)}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

const STATUS_GROUPS = ['proposed', 'ready', 'paid_out', 'repaying', 'late', 'defaulted', 'closed'] as const;

function Facilities({ view, ledgers }: { view: FinanceView; ledgers: { id: string; buyerName: string }[] }) {
  if (view.facilities.length === 0) {
    return (
      <Typography color="text.secondary">{view.viewingAs === 'buyer' ? 'No draws on this side.' : 'No draws yet.'}</Typography>
    );
  }
  return (
    <Stack spacing={2}>
      {STATUS_GROUPS.filter((status) => view.facilities.some((facility) => facility.status === status)).map((status) => (
        <Stack key={status} spacing={1}>
          <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600 }}>{DEAL_STATUS_LABEL[status]}</Typography>
          {view.facilities
            .filter((facility) => facility.status === status)
            .map((facility) => {
              const buyer = ledgers.find((ledger) => ledger.id === facility.ledgerId)?.buyerName ?? 'Counterparty';
              return (
                <Stack
                  key={facility.id}
                  component={Link}
                  href={`/platform/finance/${facility.id}`}
                  spacing={0.5}
                  sx={{
                    p: 1.5,
                    textDecoration: 'none',
                    color: 'inherit',
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: 'divider',
                    bgcolor: 'background.paper',
                    '&:hover': { borderColor: 'primary.main' },
                  }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
                    <Typography sx={{ fontWeight: 600 }}>{facility.reference}</Typography>
                    <Chip size="small" label={DEAL_STATUS_LABEL[facility.status]} />
                  </Stack>
                  <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                    {buyer} · {PHASE_LABEL[facility.phase]} · {usd(facility.advanceCents)} · due {formatDue(facility.dueOn)}
                  </Typography>
                </Stack>
              );
            })}
        </Stack>
      ))}
    </Stack>
  );
}

function Payables({ view }: { view: FinanceView }) {
  return (
    <Stack spacing={1}>
      <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600 }}>Invoices you will pay</Typography>
      {view.payables.length === 0 ? (
        <Typography color="text.secondary">No invoices approved yet.</Typography>
      ) : (
        view.payables.map((payable) => (
          <Box
            key={payable.id}
            sx={{
              p: 1.5,
              borderRadius: '8px',
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: 'background.paper',
            }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={2}>
              <Typography sx={{ fontWeight: 600 }}>{payable.supplierName}</Typography>
              <Typography sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                {usd(addCents(payable.invoiceCents, payable.feeCents))}
              </Typography>
            </Stack>
            <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>
              {payable.reference} · due {formatDue(payable.dueOn)}
            </Typography>
          </Box>
        ))
      )}
    </Stack>
  );
}
