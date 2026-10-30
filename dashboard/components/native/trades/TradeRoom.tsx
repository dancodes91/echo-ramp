'use client';

import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { PageSkeleton } from '@/components/system/QueryState';
import { ESCROW_STATUS_LABEL, formatUsdFromCents, otherRole, parseUsdToCents, projectTradeView, remainingCents, type FundingSource, type RulingKind, type TradeDocument } from '@/lib/trades/model';
import { tradePathway, viewerRoleTitle } from '@/lib/trades/pathway';
import { useTradeStore } from '@/lib/trades/use-trades';

import { DocumentPreviewDialog } from './DocumentPreviewDialog';
import { FileKindDialog } from './FileKindDialog';
import { MilestoneRail } from './MilestoneRail';
import { TradeChat } from './TradeChat';
import { TradeDetails } from './TradeDetails';

type DialogKind = 'pay' | 'dispute' | 'ruling' | 'extension' | 'split' | null;

function statusColor(status: string): 'default' | 'warning' | 'success' | 'error' {
  if (status === 'awaiting_funds' || status === 'agreed' || status === 'disputed') {
    return 'warning';
  }
  if (status === 'released' || status === 'funded' || status === 'in_progress' || status === 'closed') {
    return 'success';
  }
  if (status === 'lapsed' || status === 'refunded') {
    return 'error';
  }
  return 'default';
}

const cardSx = {
  p: { xs: 2, md: 2.5 },
  borderRadius: '8px',
  border: '1px solid',
  borderColor: 'divider',
  bgcolor: 'background.paper',
} as const;

export function TradeRoom({ tradeId }: { tradeId: string }) {
  const store = useTradeStore();
  const record = store.trades?.find((trade) => trade.id === tradeId) ?? null;
  const [seeingOther, setSeeingOther] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [filing, setFiling] = useState(false);
  const [preview, setPreview] = useState<TradeDocument | null>(null);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [dateAnchor, setDateAnchor] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState<FundingSource>('balance');
  const [reason, setReason] = useState('');
  const [ruling, setRuling] = useState<RulingKind>('release');
  const [share, setShare] = useState('50');
  const [nextDate, setNextDate] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setSeeingOther(false);
    setInspectedId(null);
    setDialog(null);
  }, [tradeId]);

  if (store.trades == null) {
    return store.error ? <Alert severity="error">{store.error}</Alert> : <PageSkeleton />;
  }

  if (!record) {
    return (
      <Stack spacing={2}>
        <Typography>This trade is not in this browser.</Typography>
        <Button component={Link} href="/platform/trades" variant="outlined">
          Back to trades
        </Button>
      </Stack>
    );
  }

  const viewingAs = seeingOther ? otherRole(record.yourRole) : record.yourRole;
  const view = projectTradeView(record, viewingAs);
  const pathway = tradePathway(view);
  const inspected =
    pathway.steps.find((step) => step.id === inspectedId) ??
    pathway.steps.find((step) => step.id === pathway.currentId) ??
    pathway.steps[0];
  const currentMilestone = view.milestones.find((milestone) => milestone.id === pathway.currentId) ?? null;
  const inspectingCurrent = inspected?.id === pathway.currentId;

  const openDocument = (documentId: string) => {
    setPreview(view.documents.find((item) => item.id === documentId) ?? null);
  };

  const download = async (document: TradeDocument) => {
    const blob = await store.getFile(document.id);
    if (!blob) {
      return;
    }
    const url = URL.createObjectURL(blob);
    const anchor = window.document.createElement('a');
    anchor.href = url;
    anchor.download = document.name;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const runPrimary = () => {
    if (!inspected?.action || !inspectingCurrent) {
      return;
    }
    if (inspected.action === 'sign-terms') {
      store.signTerms(record.id, viewingAs);
      setInspectedId(null);
      return;
    }
    if (inspected.action === 'sign-agreement') {
      store.signAgreement(record.id, viewingAs);
      setInspectedId(null);
      return;
    }
    if (inspected.action === 'pay') {
      setAmount('');
      setSource('balance');
      setActionError(null);
      setDialog('pay');
      return;
    }
    if (inspected.action === 'evidence') {
      store.recordEvidence(record.id, inspected.id);
      setInspectedId(null);
      return;
    }
    if (inspected.action === 'release') {
      store.releaseMilestone(record.id, inspected.id);
      setInspectedId(null);
      return;
    }
    if (inspected.action === 'fee') {
      store.recordReviewerFee(record.id, viewingAs, inspected.id);
      return;
    }
    if (inspected.action === 'ruling') {
      setRuling('release');
      setShare('50');
      setActionError(null);
      setDialog('ruling');
    }
  };

  const completedCount = pathway.steps.filter((step) => step.tone === 'completed').length;
  const needsAction = inspectingCurrent && Boolean(inspected?.actionLabel);

  return (
    <Stack spacing={2} sx={{ minWidth: 0, pb: 2 }}>
      {store.error ? (
        <Alert severity="error" onClose={store.clearError}>
          {store.error}
        </Alert>
      ) : null}
      {actionError && dialog == null ? (
        <Alert severity="error" onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      ) : null}

      <Box sx={cardSx}>
        <Button component={Link} href="/platform/trades" variant="text" size="small" sx={{ minHeight: 32, px: 0, mb: 1 }}>
          Trades
        </Button>
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={2}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h4" sx={{ fontSize: { xs: '1.35rem', sm: '1.6rem' } }}>
              {view.goods}
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: '0.9rem' }}>
              {viewerRoleTitle(viewingAs)} ↔ {viewerRoleTitle(otherRole(viewingAs))} · {record.counterpartyName}
            </Typography>
            <Stack direction="row" alignItems="center" gap={1} sx={{ mt: 1, flexWrap: 'wrap' }}>
              <Chip size="small" variant="outlined" label="Demonstration" />
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                {view.reference}
              </Typography>
            </Stack>
          </Box>
          <Chip size="small" color={statusColor(view.memberStatus)} label={ESCROW_STATUS_LABEL[view.memberStatus]} sx={{ flexShrink: 0 }} />
        </Stack>
        <Button variant="text" size="small" onClick={() => setSeeingOther((value) => !value)} sx={{ px: 0, mt: 1 }}>
          {seeingOther ? 'Back to your view' : `View as the ${viewerRoleTitle(otherRole(record.yourRole)).toLowerCase()}`}
        </Button>

        <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={2} sx={{ mt: 2.5 }}>
          <Typography sx={{ fontWeight: 700 }}>Trade progress</Typography>
          <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
            {completedCount} completed
          </Typography>
        </Stack>
        <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: '0.9rem' }}>
          {pathway.placeLine}
        </Typography>
        <MilestoneRail pathway={pathway} selectedId={inspected?.id ?? pathway.steps[0].id} onSelect={setInspectedId} />
        <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={2} sx={{ mt: 1 }}>
          <Typography sx={{ fontWeight: 700 }}>
            {inspectingCurrent ? 'Current step' : 'Selected step'}: {inspected?.title}
          </Typography>
          {needsAction ? (
            <Typography color="primary" sx={{ fontSize: '0.85rem', fontWeight: 700, flexShrink: 0 }}>
              Action required
            </Typography>
          ) : null}
        </Stack>
        <Typography sx={{ mt: 1 }}>{inspected?.detail}</Typography>
        {inspected?.amountLabel ? (
          <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={2} sx={{ mt: 2 }}>
            <Typography color="text.secondary">{inspected.id === 'funds' ? 'Expected amount' : 'Amount'}</Typography>
            <Typography sx={{ fontWeight: 700, fontSize: { xs: '1.15rem', sm: '1.45rem' }, fontVariantNumeric: 'tabular-nums' }}>
              {inspected.amountLabel}
            </Typography>
          </Stack>
        ) : null}
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 2 }}>
          <Stack direction="row" spacing={2}>
            <Button variant="text" size="small" onClick={(event) => setDateAnchor(event.currentTarget)} sx={{ px: 0 }}>
              Move the date
            </Button>
            <Button variant="text" size="small" onClick={(event) => setMenuAnchor(event.currentTarget)} sx={{ px: 0 }}>
              More
            </Button>
          </Stack>
          {needsAction ? (
            <Button variant="contained" onClick={runPrimary}>
              {inspected?.actionLabel}
            </Button>
          ) : null}
        </Stack>
      </Box>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
          gap: 2,
          alignItems: 'start',
        }}
      >
        <TradeDetails
          view={view}
          counterpartyName={record.counterpartyName}
          onAddFiles={(files) => {
            store.clearError();
            setPendingFiles(files);
          }}
          onOpenDocument={setPreview}
          onDownload={(document) => {
            void download(document);
          }}
          onRemove={(documentId) => {
            void store.removeFile(record.id, viewingAs, documentId);
          }}
        />
        <Box sx={{ ...cardSx, minHeight: 360, display: 'flex', flexDirection: 'column' }}>
          <Typography sx={{ fontWeight: 700, mb: 1 }}>Activity</Typography>
          <Box sx={{ height: { xs: 420, md: 460 } }}>
          <TradeChat
            view={view}
            onSend={(body) => store.send(record.id, viewingAs, body)}
            onAttach={(files) => {
              store.clearError();
              setPendingFiles(files);
            }}
            onOpenDocument={openDocument}
          />
          </Box>
        </Box>
      </Box>

      <Menu anchorEl={dateAnchor} open={dateAnchor != null} onClose={() => setDateAnchor(null)}>
        {view.escrowStatus === 'awaiting_funds' ? (
          <MenuItem
            onClick={() => {
              setDateAnchor(null);
              store.passFundingDate(record.id);
              setInspectedId(null);
            }}
          >
            Funding date passed
          </MenuItem>
        ) : null}
        {view.escrowStatus === 'funded' ? (
          <MenuItem
            onClick={() => {
              setDateAnchor(null);
              store.passPerformanceDate(record.id);
            }}
          >
            Performance date passed
          </MenuItem>
        ) : null}
        {inspectingCurrent && currentMilestone?.taskStatus === 'window' && !currentMilestone.windowPassed ? (
          <MenuItem
            onClick={() => {
              setDateAnchor(null);
              store.passWindow(record.id, currentMilestone.id);
            }}
          >
            Dispute window passed
          </MenuItem>
        ) : null}
        {inspectingCurrent && currentMilestone?.taskStatus === 'disputed' ? (
          <MenuItem
            onClick={() => {
              setDateAnchor(null);
              store.passDisputeCap(record.id, currentMilestone.id);
              setInspectedId(null);
            }}
          >
            Dispute cap passed
          </MenuItem>
        ) : null}
        {view.escrowStatus !== 'awaiting_funds' && view.escrowStatus !== 'funded' ? <MenuItem disabled>Nothing to move yet</MenuItem> : null}
      </Menu>
      <Menu anchorEl={menuAnchor} open={menuAnchor != null} onClose={() => setMenuAnchor(null)}>
        {inspectingCurrent && currentMilestone?.taskStatus === 'window' && !currentMilestone.windowPassed ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              setReason('');
              setDialog('dispute');
            }}
          >
            Raise a dispute
          </MenuItem>
        ) : null}
        {view.escrowStatus === 'funded' || view.escrowStatus === 'awaiting_funds' ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              setNextDate(view.performanceDeadline);
              setDialog('extension');
            }}
          >
            Propose a new performance date
          </MenuItem>
        ) : null}
        {view.escrowStatus === 'funded' || view.escrowStatus === 'awaiting_funds' ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              store.proposeAgreement(record.id, viewingAs, 'cancel');
            }}
          >
            Propose to cancel
          </MenuItem>
        ) : null}
        {view.escrowStatus === 'funded' ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              setShare('50');
              setDialog('split');
            }}
          >
            Propose a split
          </MenuItem>
        ) : null}
      </Menu>

      <FileKindDialog
        files={pendingFiles}
        busy={filing}
        error={store.error}
        onClose={() => {
          if (!filing) {
            setPendingFiles(null);
          }
        }}
        onConfirm={(items) => {
          setFiling(true);
          void store.shareFiles(record.id, viewingAs, items).then((ok) => {
            setFiling(false);
            if (ok) {
              setPendingFiles(null);
            }
          });
        }}
      />
      <DocumentPreviewDialog document={preview} load={store.getFile} onClose={() => setPreview(null)} />

      <Dialog open={dialog === 'pay'} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Record a payment</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              This updates the trade record. It does not send or lock funds.
            </Typography>
            <TextField
              label="Amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              slotProps={{ input: { startAdornment: <InputAdornment position="start">USD</InputAdornment> } }}
              helperText={`Still to record USD ${formatUsdFromCents(remainingCents(record))}.`}
            />
            <TextField select label="How it was paid" value={source} onChange={(event) => setSource(event.target.value as FundingSource)}>
              <MenuItem value="balance">Recorded on the account</MenuItem>
              <MenuItem value="bank">Recorded as a bank transfer</MenuItem>
            </TextField>
            {actionError && dialog === 'pay' ? <Alert severity="error">{actionError}</Alert> : null}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              const cents = parseUsdToCents(amount);
              if (!cents) {
                setActionError('Enter an amount in USD, with up to 2 decimal places.');
                return;
              }
              const paid = store.recordPayment(record.id, viewingAs, cents, source);
              if (paid) {
                setDialog(null);
                setInspectedId(null);
              }
            }}
          >
            Record payment
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={dialog === 'dispute'} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Raise a dispute</DialogTitle>
        <DialogContent>
          <Typography color="text.secondary" sx={{ fontSize: '0.9rem', mb: 1 }}>
            This updates the trade record. It does not move funds.
          </Typography>
          <TextField label="Reason" value={reason} onChange={(event) => setReason(event.target.value)} fullWidth multiline minRows={3} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              if (currentMilestone) {
                store.raiseDispute(record.id, viewingAs, currentMilestone.id, reason);
              }
              setDialog(null);
            }}
          >
            Raise dispute
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={dialog === 'ruling'} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Record demo decision</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              This is a demonstration record, not an independent ruling and not an arbitrator. It updates this trade and does not move funds.
            </Typography>
            <TextField select label="Outcome" value={ruling} onChange={(event) => setRuling(event.target.value as RulingKind)}>
              <MenuItem value="release">Release</MenuItem>
              <MenuItem value="refund">Refund</MenuItem>
              <MenuItem value="split">Split</MenuItem>
            </TextField>
            {ruling === 'split' ? (
              <TextField
                label="Supplier share"
                value={share}
                onChange={(event) => setShare(event.target.value)}
                helperText="Whole percent of this milestone, from 1 to 99."
              />
            ) : null}
            {actionError && dialog === 'ruling' ? <Alert severity="error">{actionError}</Alert> : null}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              if (!currentMilestone) {
                return;
              }
              const bps = ruling === 'split' ? Number(share) * 100 : null;
              const recorded = store.recordRuling(record.id, currentMilestone.id, ruling, bps);
              if (recorded) {
                setDialog(null);
                setInspectedId(null);
              }
            }}
          >
            Record demo decision
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={dialog === 'extension'} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>New performance date</DialogTitle>
        <DialogContent>
          <TextField
            label="Performance date"
            type="date"
            value={nextDate}
            onChange={(event) => setNextDate(event.target.value)}
            fullWidth
            sx={{ mt: 1 }}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              store.proposeAgreement(record.id, viewingAs, 'extension', { performanceDate: nextDate });
              setDialog(null);
            }}
          >
            Propose
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={dialog === 'split'} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Split what is still locked</DialogTitle>
        <DialogContent>
          <TextField
            label="Supplier share"
            value={share}
            onChange={(event) => setShare(event.target.value)}
            helperText="Whole percent, from 1 to 99. Both sides agree before it applies."
            fullWidth
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              store.proposeAgreement(record.id, viewingAs, 'split', { supplierShareBps: Number(share) * 100 });
              setDialog(null);
            }}
          >
            Propose
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
