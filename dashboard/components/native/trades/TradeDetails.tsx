'use client';

import { Box, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { formatDeadline } from '@/lib/trades/display';
import {
  ESCROW_STATUS_LABEL,
  EVIDENCE_LABEL,
  FEE_BEARER_LABEL,
  FUNDING_SOURCE_LABEL,
  REVIEWER_KIND_LABEL,
  formatUsdFromCents,
  recordedCents,
  remainingCents,
  roleLabel,
  sampleLockFeeCents,
  type TradeDocument,
  type TradeView,
} from '@/lib/trades/model';

import { DocumentFolder } from './DocumentFolder';

const sectionSx = {
  p: 1.5,
  borderRadius: '8px',
  border: '1px solid',
  borderColor: 'divider',
  bgcolor: 'background.paper',
} as const;

export function TradeDetails({
  view,
  counterpartyName,
  onAddFiles,
  onOpenDocument,
  onDownload,
  onRemove,
}: {
  view: TradeView;
  counterpartyName: string;
  onAddFiles: (files: File[]) => void;
  onOpenDocument: (document: TradeDocument) => void;
  onDownload: (document: TradeDocument) => void;
  onRemove: (documentId: string) => void;
}) {
  const recorded = recordedCents(view);
  const remaining = remainingCents(view);
  const fee = sampleLockFeeCents(view.amountCents);
  return (
    <Stack spacing={1.5}>
      <Box sx={sectionSx}>
        <SectionTitle>Terms</SectionTitle>
        <Field label="With" value={view.correspondentName} />
        <Field label="Your side" value={roleLabel(view.viewingAs)} />
        <Field label="Reviewer" value={`${view.reviewerName} · ${REVIEWER_KIND_LABEL[view.reviewerKind]}`} />
        <Field label="Status" value={ESCROW_STATUS_LABEL[view.memberStatus]} />
        <Field label="Funding date" value={formatDeadline(view.fundingDeadline)} />
        <Field label="Performance date" value={formatDeadline(view.performanceDeadline)} />
        <Field label="Amount" value={`USD ${formatUsdFromCents(view.amountCents)}`} />
        <Field label="Recorded" value={`USD ${formatUsdFromCents(recorded)}`} />
        <Field label="Still to record" value={`USD ${formatUsdFromCents(remaining)}`} />
        <Field label="Sample fee" value={`USD ${formatUsdFromCents(fee)} · ${FEE_BEARER_LABEL[view.feeBearer]}`} />
        <Field label="Debtor signed" value={view.debtorSignedTermsAt ? 'Yes' : 'Not yet'} />
        <Field label="Supplier signed" value={view.supplierSignedTermsAt ? 'Yes' : 'Not yet'} />
        {view.payments.map((payment) => (
          <Field
            key={payment.id}
            label="Payment"
            value={`USD ${formatUsdFromCents(payment.amountCents)} · ${FUNDING_SOURCE_LABEL[payment.source]}`}
          />
        ))}
        {view.milestones.map((milestone) => (
          <Field
            key={milestone.id}
            label={milestone.title}
            value={`${EVIDENCE_LABEL[milestone.evidenceKind]} · USD ${formatUsdFromCents(milestone.amountCents)}`}
          />
        ))}
        {view.preview ? (
          <Typography sx={{ display: 'block', pt: 0.5, fontSize: '0.75rem', color: 'text.secondary' }}>
            Showing what {counterpartyName} sees.
          </Typography>
        ) : null}
      </Box>
      <DocumentFolder view={view} onAdd={onAddFiles} onOpen={onOpenDocument} onDownload={onDownload} onRemove={onRemove} />
    </Stack>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'text.secondary' }}>{children}</Typography>;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" gap={2} sx={{ py: 0.35 }}>
      <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: '0.75rem', fontWeight: 500, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Typography>
    </Stack>
  );
}
