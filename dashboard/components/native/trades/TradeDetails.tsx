'use client';

import { Box, Button, Stack, Switch, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { formatDeadline } from '@/lib/trades/display';
import { ESCROW_STATUS_LABEL, formatUsdFromCents, roleLabel, type TradeDocument, type TradeView } from '@/lib/trades/model';

import { DocumentFolder } from './DocumentFolder';
import { MilestoneRail } from './MilestoneRail';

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
  seeingOther,
  onSeeingOther,
  onSign,
  onMarkFunded,
  onMarkReleased,
  onRecordRefund,
  onAddFiles,
  onOpenDocument,
  onDownload,
  onRemove,
}: {
  view: TradeView;
  counterpartyName: string;
  seeingOther: boolean;
  onSeeingOther: (value: boolean) => void;
  onSign: (milestoneId: string) => void;
  onMarkFunded: () => void;
  onMarkReleased: () => void;
  onRecordRefund: () => void;
  onAddFiles: (files: File[]) => void;
  onOpenDocument: (document: TradeDocument) => void;
  onDownload: (document: TradeDocument) => void;
  onRemove: (documentId: string) => void;
}) {
  const everyMilestoneSigned = view.milestones.every(
    (milestone) => milestone.importerSignedAt && milestone.exporterSignedAt,
  );
  const canFund = view.viewingAs === 'importer' && view.escrowStatus === 'awaiting_funds';
  const canRelease = view.escrowStatus === 'funded' && everyMilestoneSigned;
  const canRefund = view.escrowStatus === 'awaiting_funds' || view.escrowStatus === 'funded';

  return (
    <Stack spacing={1.5} sx={{ p: 1.5 }}>
      <Box sx={sectionSx}>
        <SectionTitle>About</SectionTitle>
        <Field label="With" value={view.correspondentName} />
        <Field label="Role" value={roleLabel(view.viewingAs)} />
        <Field label="Reviewer" value={view.reviewerName} />
        <Field label="Status" value={ESCROW_STATUS_LABEL[view.escrowStatus]} />
        <Field label="Funding date" value={formatDeadline(view.fundingDeadline)} />
        <Field label="Performance date" value={formatDeadline(view.performanceDeadline)} />
        <Field label="Amount" value={`USD ${formatUsdFromCents(view.amountCents)}`} />
        {canFund || canRelease || canRefund ? (
          <Stack direction="row" flexWrap="wrap" gap={1} sx={{ pt: 1 }}>
            {canFund ? (
              <Button size="small" variant="contained" onClick={onMarkFunded}>
                Mark funded
              </Button>
            ) : null}
            {canRelease ? (
              <Button size="small" variant="contained" onClick={onMarkReleased}>
                Mark released
              </Button>
            ) : null}
            {canRefund ? (
              <Button size="small" variant="outlined" onClick={onRecordRefund}>
                Record a refund
              </Button>
            ) : null}
          </Stack>
        ) : null}
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ pt: 0.75 }}>
          <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>What they see</Typography>
          <Switch
            size="small"
            checked={seeingOther}
            onChange={(event) => onSeeingOther(event.target.checked)}
            inputProps={{ 'aria-label': 'What the other party sees' }}
          />
        </Stack>
        {view.preview ? (
          <Typography sx={{ display: 'block', pt: 0.5, fontSize: '0.75rem', color: 'text.secondary' }}>
            Showing what {counterpartyName} sees. Finance on this side stays here.
          </Typography>
        ) : null}
      </Box>
      <MilestoneRail view={view} onSign={onSign} />
      <DocumentFolder
        view={view}
        onAdd={onAddFiles}
        onOpen={onOpenDocument}
        onDownload={onDownload}
        onRemove={onRemove}
      />
    </Stack>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Typography sx={{ mb: 1, fontSize: '0.8125rem', fontWeight: 600 }}>{children}</Typography>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={2} sx={{ py: 0.5 }}>
      <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', flexShrink: 0 }}>{label}</Typography>
      <Typography
        sx={{ fontSize: '0.8125rem', fontWeight: 500, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
      >
        {value}
      </Typography>
    </Stack>
  );
}
