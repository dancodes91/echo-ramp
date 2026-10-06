'use client';

import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import Link from 'next/link';

import { PageHeader } from '@/components/native/PageHeader';
import { PageSkeleton } from '@/components/system/QueryState';
import { formatDue } from '@/lib/finance/display';
import {
  COLLECTION_ORDER,
  DEAL_STATUSES,
  DEAL_STATUS_LABEL,
  PHASE_LABEL,
  projectFinanceView,
  type DealStatus,
  type Facility,
} from '@/lib/finance/model';
import { useFinanceStore } from '@/lib/finance/use-finance';
import { formatUsdFromCents } from '@/lib/trades/model';

import { useFinancePreview } from './FinancePreview';

function usd(cents: string): string {
  return `USD ${formatUsdFromCents(cents)}`;
}

export function FinanceDeal({ dealId }: { dealId: string }) {
  const store = useFinanceStore();
  const { role } = useFinancePreview();

  if (store.book == null) {
    return <PageSkeleton />;
  }

  const view = projectFinanceView(store.book, role);
  const facility = view.facilities.find((item) => item.id === dealId) ?? null;
  const stored = store.book.facilities.some((item) => item.id === dealId);

  return (
    <Stack spacing={2}>
      <Button component={Link} href="/platform/finance" variant="text" sx={{ alignSelf: 'flex-start', px: 0 }}>
        Finance
      </Button>
      {facility ? (
        <DealBody
          facility={facility}
          buyerName={store.book.ledgers.find((ledger) => ledger.id === facility.ledgerId)?.buyerName ?? 'Buyer'}
        />
      ) : (
        <PageHeader
          title="Finance"
          subtitle={
            stored && role === 'buyer'
              ? 'This draw stays on the supplier side.'
              : 'This deal is not in the sample book.'
          }
        />
      )}
    </Stack>
  );
}

function DealBody({ facility, buyerName }: { facility: Facility; buyerName: string }) {
  return (
    <Stack spacing={1.5}>
      <PageHeader
        title={facility.reference}
        subtitle={`${buyerName} · ${PHASE_LABEL[facility.phase]}`}
        actions={<Chip size="small" label={DEAL_STATUS_LABEL[facility.status]} />}
      />
      <Timeline status={facility.status} />
      <Box
        sx={{
          p: 1.5,
          borderRadius: '8px',
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <Typography sx={{ mb: 1, fontSize: '0.8125rem', fontWeight: 600 }}>Amounts</Typography>
        <Amount label="Advance" value={usd(facility.advanceCents)} />
        <Amount label="Sample fee" value={usd(facility.feeCents)} />
        <Amount label="Due" value={formatDue(facility.dueOn)} />
      </Box>
      <Box
        sx={{
          p: 1.5,
          borderRadius: '8px',
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <Typography sx={{ mb: 1, fontSize: '0.8125rem', fontWeight: 600 }}>When they pay</Typography>
        {COLLECTION_ORDER.map((line) => (
          <Typography key={line} sx={{ py: 0.25, fontSize: '0.8125rem', color: 'text.secondary' }}>
            {line}
          </Typography>
        ))}
      </Box>
    </Stack>
  );
}

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" gap={2} sx={{ py: 0.5 }}>
      <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: '0.8125rem', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Stack>
  );
}

function Timeline({ status }: { status: DealStatus }) {
  const current = status === 'late' ? 'repaying' : status;
  const currentIndex = DEAL_STATUSES.indexOf(current);
  return (
    <Box
      sx={{
        p: 1.5,
        borderRadius: '8px',
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
        <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600 }}>Status</Typography>
        {status === 'late' ? <Chip size="small" color="warning" label="Late" /> : null}
      </Stack>
      <Stack spacing={0.75}>
        {DEAL_STATUSES.map((step, index) => {
          const reached = index <= currentIndex;
          return (
            <Typography
              key={step}
              sx={{
                fontSize: '0.8125rem',
                fontWeight: step === current ? 600 : 400,
                color: reached ? 'text.primary' : 'text.secondary',
              }}
            >
              {DEAL_STATUS_LABEL[step]}
            </Typography>
          );
        })}
      </Stack>
    </Box>
  );
}
