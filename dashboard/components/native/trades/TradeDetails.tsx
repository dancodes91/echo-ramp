'use client';

import { Box, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { formatDeadline, formatWhen } from '@/lib/trades/display';
import {
  ESCROW_STATUS_LABEL,
  EVIDENCE_LABEL,
  FEE_BEARER_LABEL,
  REVIEWER_KIND_LABEL,
  companyName,
  formatUsdFromCents,
  recordedCents,
  remainingCents,
  sampleLockFeeCents,
  type TradeDocument,
  type TradeView,
} from '@/lib/trades/model';

import { WINDOW } from '@/lib/trades/window';

import { DocumentFolder } from './DocumentFolder';

const sectionSx = {
  p: 1.5,
  borderRadius: '8px',
  border: '1px solid',
  borderColor: 'divider',
  bgcolor: 'background.paper',
} as const;

const windowSectionSx = {
  p: 2.25,
  borderRadius: '8px',
  bgcolor: WINDOW.card,
  color: WINDOW.text,
} as const;

export function TradeDetails({
  view,
  counterpartyName,
  onAddFiles,
  onOpenDocument,
  onDownload,
  onRemove,
  showDocuments = true,
  appearance = 'app',
}: {
  view: TradeView;
  counterpartyName: string;
  onAddFiles: (files: File[]) => void;
  onOpenDocument: (document: TradeDocument) => void;
  onDownload: (document: TradeDocument) => void;
  onRemove: (documentId: string) => void;
  showDocuments?: boolean;
  appearance?: 'app' | 'window';
}) {
  const recorded = recordedCents(view);
  const remaining = remainingCents(view);
  const fee = sampleLockFeeCents(view.amountCents);
  const windowed = appearance === 'window';
  return (
    <Stack spacing={1.5}>
      <Box component="section" aria-label="Terms" sx={windowed ? windowSectionSx : sectionSx}>
        <SectionTitle windowed={windowed}>Terms</SectionTitle>
        <Field windowed={windowed} label="Counterparty" value={view.correspondentName} />
        <Field windowed={windowed} label="Your company" value={companyName(view, view.viewingAs)} />
        <Field windowed={windowed} label="Reviewer" value={`${view.reviewerName} · ${REVIEWER_KIND_LABEL[view.reviewerKind]}`} />
        <Field windowed={windowed} label="Status" value={ESCROW_STATUS_LABEL[view.memberStatus]} />
        <Field windowed={windowed} label="Fund by" value={formatDeadline(view.fundingDeadline)} />
        <Field windowed={windowed} label="Performance date" value={formatDeadline(view.performanceDeadline)} />
        <Field windowed={windowed} label="Amount" value={`USD ${formatUsdFromCents(view.amountCents)}`} />
        <Field windowed={windowed} label="Recorded" value={`USD ${formatUsdFromCents(recorded)}`} />
        <Field windowed={windowed} label="Still to record" value={`USD ${formatUsdFromCents(remaining)}`} />
        <Field windowed={windowed} label="Sample fee" value={`USD ${formatUsdFromCents(fee)} · ${FEE_BEARER_LABEL[view.feeBearer]}`} />
        <Field
          windowed={windowed}
          label="Importer signature"
          value={
            view.debtorSignedTermsAt
              ? `${companyName(view, 'importer')} · ${formatWhen(view.debtorSignedTermsAt)}`
              : `${companyName(view, 'importer')} · Not signed`
          }
        />
        <Field
          windowed={windowed}
          label="Exporter signature"
          value={
            view.supplierSignedTermsAt
              ? `${companyName(view, 'exporter')} · ${formatWhen(view.supplierSignedTermsAt)}`
              : `${companyName(view, 'exporter')} · Not signed`
          }
        />
        {view.payments.map((payment) => (
          <Field
            windowed={windowed}
            key={payment.id}
            label="Recorded amount"
            value={`USD ${formatUsdFromCents(payment.amountCents)}`}
          />
        ))}
        {view.milestones.map((milestone) => (
          <Field
            windowed={windowed}
            key={milestone.id}
            label={milestone.title}
            value={`${EVIDENCE_LABEL[milestone.evidenceKind]} · USD ${formatUsdFromCents(milestone.amountCents)}`}
          />
        ))}
        {view.preview ? (
          <Typography sx={{ display: 'block', pt: 0.5, fontSize: '0.75rem', color: windowed ? WINDOW.faint : 'text.secondary' }}>
            Showing what {counterpartyName} sees. Private funding stays on that side.
          </Typography>
        ) : null}
      </Box>
      {showDocuments ? (
        <DocumentFolder
          appearance={appearance}
          view={view}
          onAdd={onAddFiles}
          onOpen={onOpenDocument}
          onDownload={onDownload}
          onRemove={onRemove}
        />
      ) : null}
    </Stack>
  );
}

function SectionTitle({ children, windowed }: { children: ReactNode; windowed: boolean }) {
  return (
    <Typography sx={{ fontSize: windowed ? '1rem' : '0.75rem', fontWeight: windowed ? 500 : 600, color: windowed ? WINDOW.text : 'text.secondary', mb: windowed ? 1 : 0 }}>
      {children}
    </Typography>
  );
}

function Field({ label, value, windowed }: { label: string; value: string; windowed: boolean }) {
  return (
    <Stack
      direction="row"
      justifyContent="space-between"
      gap={2}
      sx={{ py: windowed ? 1 : 0.35, borderTop: windowed ? `1px solid ${WINDOW.line}` : 'none' }}
    >
      <Typography sx={{ fontSize: windowed ? '0.8125rem' : '0.75rem', color: windowed ? WINDOW.faint : 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: windowed ? '0.8125rem' : '0.75rem', fontWeight: 500, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: windowed ? WINDOW.text : 'text.primary' }}>
        {value}
      </Typography>
    </Stack>
  );
}
