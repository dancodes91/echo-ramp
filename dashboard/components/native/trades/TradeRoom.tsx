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
  Drawer,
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
import { useFinanceStore } from '@/lib/finance/use-finance';
import {
  ESCROW_STATUS_LABEL,
  formatUsdFromCents,
  otherRole,
  parseUsdToCents,
  projectTradeView,
  remainingCents,
  sumCents,
  type FundingSource,
  type RulingKind,
  type TradeDocument,
  type TradeView,
} from '@/lib/trades/model';
import { useTradeStore } from '@/lib/trades/use-trades';

import { DocumentPreviewDialog } from './DocumentPreviewDialog';
import { FileKindDialog } from './FileKindDialog';
import { FinanceDrawer } from './FinanceDrawer';
import { MilestoneRail } from './MilestoneRail';
import { TradeChat } from './TradeChat';
import { TradeDetails } from './TradeDetails';

type DialogKind = 'pay' | 'dispute' | 'ruling' | 'extension' | 'split' | null;

function primaryFor(view: TradeView, milestoneId: string | null): { id: string; label: string } | null {
  const youSigned = view.viewingAs === 'importer' ? view.debtorSignedTermsAt : view.supplierSignedTermsAt;
  if (view.escrowStatus === 'agreed') {
    return youSigned ? null : { id: 'sign-terms', label: 'Sign the terms' };
  }
  if (view.pendingAgreement) {
    const signed = view.viewingAs === 'importer' ? view.pendingAgreement.debtorSignedAt : view.pendingAgreement.supplierSignedAt;
    if (!signed) {
      return { id: 'sign-agreement', label: 'Agree' };
    }
  }
  if (view.escrowStatus === 'awaiting_funds' && view.viewingAs === 'importer') {
    return { id: 'pay', label: 'Record a payment' };
  }
  if (view.escrowStatus !== 'funded') {
    return null;
  }
  const milestone =
    view.milestones.find((item) => item.id === milestoneId) ??
    view.milestones.find((item) => item.taskStatus !== 'released' && item.taskStatus !== 'refunded' && item.taskStatus !== 'ruled');
  if (!milestone) {
    return null;
  }
  if (milestone.taskStatus === 'disputed' && milestone.dispute) {
    const feeAt = view.viewingAs === 'importer' ? milestone.dispute.debtorFeeAt : milestone.dispute.supplierFeeAt;
    if (!feeAt) {
      return { id: 'fee', label: 'Record the reviewer fee' };
    }
    if (milestone.dispute.debtorFeeAt && milestone.dispute.supplierFeeAt && !milestone.dispute.ruling) {
      return { id: 'ruling', label: 'Record the ruling' };
    }
    return null;
  }
  if (milestone.taskStatus === 'window' && milestone.windowPassed && !milestone.dispute) {
    return { id: 'release', label: 'Release this milestone' };
  }
  if (milestone.taskStatus === 'open') {
    return { id: 'evidence', label: 'Record evidence' };
  }
  return null;
}

export function TradeRoom({ tradeId }: { tradeId: string }) {
  const store = useTradeStore();
  const finance = useFinanceStore();
  const record = store.trades?.find((trade) => trade.id === tradeId) ?? null;
  const [seeingOther, setSeeingOther] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [filing, setFiling] = useState(false);
  const [preview, setPreview] = useState<TradeDocument | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [dateAnchor, setDateAnchor] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState<FundingSource>('balance');
  const [reason, setReason] = useState('');
  const [ruling, setRuling] = useState<RulingKind>('release');
  const [share, setShare] = useState('50');
  const [nextDate, setNextDate] = useState('');

  useEffect(() => {
    setSeeingOther(false);
    setFinanceOpen(false);
    setDetailsOpen(false);
    setSelectedId(null);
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
  const selected = view.milestones.find((milestone) => milestone.id === selectedId) ?? view.milestones[0] ?? null;
  const primary = primaryFor(view, selected?.id ?? null);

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
    if (!primary || !selected) {
      if (primary?.id === 'sign-terms') {
        store.signTerms(record.id, viewingAs);
      }
      return;
    }
    if (primary.id === 'sign-terms') {
      store.signTerms(record.id, viewingAs);
      return;
    }
    if (primary.id === 'sign-agreement') {
      store.signAgreement(record.id, viewingAs);
      return;
    }
    if (primary.id === 'pay') {
      setAmount('');
      setSource('balance');
      setDialog('pay');
      return;
    }
    if (primary.id === 'evidence') {
      store.recordEvidence(record.id, selected.id);
      return;
    }
    if (primary.id === 'release') {
      store.releaseMilestone(record.id, selected.id);
      return;
    }
    if (primary.id === 'fee') {
      store.recordReviewerFee(record.id, viewingAs, selected.id);
      return;
    }
    if (primary.id === 'ruling') {
      setRuling('release');
      setShare('50');
      setDialog('ruling');
    }
  };

  const details = () => (
    <TradeDetails
      view={view}
      counterpartyName={record.counterpartyName}
      seeingOther={seeingOther}
      onSeeingOther={setSeeingOther}
      primaryLabel={primary?.label ?? null}
      onPrimary={runPrimary}
      onOpenDates={setDateAnchor}
      onOpenMenu={setMenuAnchor}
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
  );

  return (
    <Box
      sx={{
        height: { xs: 'calc(100dvh - 188px)', md: 'calc(100dvh - 128px)' },
        minHeight: 480,
        display: 'flex',
        flexDirection: { xs: 'column', md: 'row' },
        minWidth: 0,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: '8px',
        overflow: 'hidden',
        bgcolor: 'background.paper',
      }}
    >
      <Box
        sx={{
          width: { xs: '100%', md: 280 },
          flexShrink: 0,
          maxHeight: { xs: 220, md: 'none' },
          overflowY: 'auto',
          borderBottom: { xs: '1px solid', md: 'none' },
          borderRight: { md: '1px solid' },
          borderColor: 'divider',
          bgcolor: 'background.default',
        }}
      >
        <MilestoneRail view={view} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <Stack
          direction="row"
          alignItems="flex-start"
          justifyContent="space-between"
          gap={2}
          sx={{ px: { xs: 2, md: 3 }, py: 2, borderBottom: '1px solid', borderColor: 'divider' }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Button component={Link} href="/platform/trades" variant="text" size="small" sx={{ minHeight: 32, px: 0, mb: 0.5 }}>
              Trades
            </Button>
            <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
              <Typography variant="h4" sx={{ fontSize: { xs: '1.35rem', sm: '1.75rem' } }}>
                {view.reference}
              </Typography>
              <Chip size="small" label={ESCROW_STATUS_LABEL[view.memberStatus]} />
            </Stack>
            <Typography color="text.secondary" sx={{ mt: 0.5 }}>
              {view.goods}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1} sx={{ flexShrink: 0, pt: 3 }}>
            <Button size="small" variant="outlined" sx={{ display: { xs: 'inline-flex', md: 'none' } }} onClick={() => setDetailsOpen(true)}>
              Details
            </Button>
            <Button size="small" variant="contained" onClick={() => setFinanceOpen(true)}>
              Your finance
            </Button>
          </Stack>
        </Stack>
        {store.error ? (
          <Alert severity="error" onClose={store.clearError} sx={{ m: 2 }}>
            {store.error}
          </Alert>
        ) : null}
        {finance.error ? (
          <Alert severity="error" onClose={finance.clearError} sx={{ m: 2 }}>
            {finance.error}
          </Alert>
        ) : null}
        <Box sx={{ flex: 1, minHeight: 0 }}>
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

      <Box
        sx={{
          display: { xs: 'none', md: 'flex' },
          width: 320,
          flexShrink: 0,
          flexDirection: 'column',
          minHeight: 0,
          borderLeft: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.default',
          overflowY: 'auto',
        }}
      >
        {details()}
      </Box>

      <Drawer
        anchor="right"
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        slotProps={{ paper: { sx: { width: { xs: '100%', sm: 380 }, bgcolor: 'background.default' } } }}
      >
        <Stack direction="row" justifyContent="flex-end" sx={{ px: 1, pt: 1 }}>
          <Button variant="text" size="small" onClick={() => setDetailsOpen(false)}>
            Close
          </Button>
        </Stack>
        {details()}
      </Drawer>

      <Menu anchorEl={dateAnchor} open={dateAnchor != null} onClose={() => setDateAnchor(null)}>
        {view.escrowStatus === 'awaiting_funds' ? (
          <MenuItem
            onClick={() => {
              setDateAnchor(null);
              store.passFundingDate(record.id);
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
        {selected?.taskStatus === 'window' && !selected.windowPassed ? (
          <MenuItem
            onClick={() => {
              setDateAnchor(null);
              store.passWindow(record.id, selected.id);
            }}
          >
            Dispute window passed
          </MenuItem>
        ) : null}
        {selected?.taskStatus === 'disputed' ? (
          <MenuItem
            onClick={() => {
              setDateAnchor(null);
              store.passDisputeCap(record.id, selected.id);
            }}
          >
            Dispute cap passed
          </MenuItem>
        ) : null}
        {view.escrowStatus !== 'awaiting_funds' && view.escrowStatus !== 'funded' ? (
          <MenuItem disabled>Nothing to move yet</MenuItem>
        ) : null}
      </Menu>
      <Menu anchorEl={menuAnchor} open={menuAnchor != null} onClose={() => setMenuAnchor(null)}>
        {selected?.taskStatus === 'window' && !selected.windowPassed ? (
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

      <FinanceDrawer
        open={financeOpen}
        view={view}
        onClose={() => setFinanceOpen(false)}
        onRequestBridge={(amountCents, tenorDays) => store.requestImporterBridge(record.id, viewingAs, amountCents, tenorDays)}
        onRequestFactoring={(invoiceAmountCents, advanceAmountCents) =>
          store.requestExporterFactoring(record.id, viewingAs, invoiceAmountCents, advanceAmountCents)
        }
        onFundFromBook={() => {
          const left = remainingCents(record);
          if (left !== '0') {
            const paid = store.recordPayment(record.id, viewingAs, left, 'finance');
            if (!paid) {
              return;
            }
          } else if (!store.noteBookFunding(record.id, viewingAs)) {
            return;
          }
          finance.openLinked({
            phase: 'debtor_early',
            counterpartyName: record.counterpartyName,
            amountCents: left === '0' ? record.amountCents : left,
            tradeId: record.id,
            dueOn: record.performanceDeadline,
          });
        }}
        onTakeEarlyPayment={(milestoneIds) => {
          if (!store.assignEarlyPayment(record.id, viewingAs, milestoneIds)) {
            return;
          }
          const chosen = record.milestones.filter((milestone) => milestoneIds.includes(milestone.id));
          finance.openLinked({
            phase: 'escrow_early',
            counterpartyName: record.counterpartyName,
            amountCents: sumCents(chosen.map((milestone) => milestone.amountCents)),
            tradeId: record.id,
            dueOn: record.performanceDeadline,
          });
        }}
      />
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
            <TextField
              label="Amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              slotProps={{ input: { startAdornment: <InputAdornment position="start">USD</InputAdornment> } }}
              helperText={`Still to record USD ${formatUsdFromCents(remainingCents(record))}.`}
            />
            <TextField select label="From" value={source} onChange={(event) => setSource(event.target.value as FundingSource)}>
              <MenuItem value="balance">Own balance</MenuItem>
              <MenuItem value="bank">Bank transfer</MenuItem>
              <MenuItem value="finance">Finance</MenuItem>
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              const cents = parseUsdToCents(amount);
              if (!cents) {
                return;
              }
              const paid = store.recordPayment(record.id, viewingAs, cents, source);
              if (paid && source === 'finance') {
                finance.openLinked({
                  phase: 'debtor_early',
                  counterpartyName: record.counterpartyName,
                  amountCents: cents,
                  tradeId: record.id,
                  dueOn: record.performanceDeadline,
                });
              }
              setDialog(null);
            }}
          >
            Record
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={dialog === 'dispute'} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Raise a dispute</DialogTitle>
        <DialogContent>
          <TextField label="Reason" value={reason} onChange={(event) => setReason(event.target.value)} fullWidth multiline minRows={3} sx={{ mt: 1 }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              if (selected) {
                store.raiseDispute(record.id, viewingAs, selected.id, reason);
              }
              setDialog(null);
            }}
          >
            Raise dispute
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={dialog === 'ruling'} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Record the ruling</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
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
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              if (!selected) {
                return;
              }
              const bps = ruling === 'split' ? Number(share) * 100 : null;
              store.recordRuling(record.id, selected.id, ruling, bps);
              setDialog(null);
            }}
          >
            Record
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
    </Box>
  );
}
