'use client';

import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  InputAdornment,
  Menu,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { Lock } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { PageSkeleton } from '@/components/system/QueryState';
import { formatDeadline, formatWhen } from '@/lib/trades/display';
import {
  companyName,
  EVIDENCE_LABEL,
  FEE_BEARER_LABEL,
  formatUsdFromCents,
  otherRole,
  parseUsdToCents,
  projectGuestTradeView,
  projectTradeView,
  remainingCents,
  REVIEWER_KIND_LABEL,
  sampleLockFeeCents,
  type ChatMessage,
  type FundingSource,
  type GuestAccess,
  type RulingKind,
  type TradeDocument,
  type TradeView,
} from '@/lib/trades/model';
import { tradePathway, type TradePathway, viewerRoleTitle } from '@/lib/trades/pathway';
import { isPersistentTradeId, useServerTrade } from '@/lib/trades/use-server-trade';
import { useTradeStore } from '@/lib/trades/use-trades';
import {
  escrowLegend,
  escrowSegments,
  isNegotiation,
  reviewWindowLabel,
  reviewWindowPercent,
  toneColor,
  usd,
  WINDOW,
  windowStatus,
} from '@/lib/trades/window';

import { DocumentFolder } from './DocumentFolder';
import { DocumentPreviewDialog } from './DocumentPreviewDialog';
import { FileKindDialog } from './FileKindDialog';
import { FinanceDrawer } from './FinanceDrawer';
import { CatalogueFlow } from './CatalogueFlow';
import { MilestoneRail } from './MilestoneRail';
import { NegotiationPanel } from './NegotiationPanel';
import { RampRecord } from './RampRecord';
import { TradeChat } from './TradeChat';
import { TradeDetails } from './TradeDetails';
import { TradeSafePanel } from './TradeSafePanel';

type DialogKind = 'pay' | 'dispute' | 'ruling' | 'extension' | 'split' | 'guest' | 'sign' | null;

const THREAD_EXPANDED_KEY = 'rheza.trade-window.expanded';

function presentPersistentPathway(pathway: TradePathway): TradePathway {
  return {
    ...pathway,
    steps: pathway.steps.map((step) => {
      if (step.action === 'pay') {
        return {
          ...step,
          detail: 'Escrow funding is a confirmed transfer to the deployed trade Safe. An application record does not fund escrow and does not authorize a release or refund.',
        };
      }
      if (step.action === 'release') {
        return {
          ...step,
          actionLabel: 'Propose Safe release',
          detail: 'This creates a Safe release proposal to the exporter treasury. It is not a confirmed transfer. Commercial acceptance does not settle the trade.',
        };
      }
      return step;
    }),
  };
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const letters = parts.map((part) => part.charAt(0).toUpperCase()).join('');
  return letters || 'R';
}

function actionPanel(
  pathway: TradePathway,
  current: TradePathway['steps'][number] | null,
  negotiating: boolean,
): { kicker: string; title: string; body: string } {
  if (!current) {
    if (pathway.placeLine === 'Lapsed') {
      return { kicker: 'Status', title: 'Funding date passed', body: pathway.actorLine };
    }
    if (pathway.placeLine === 'Settled' || pathway.placeLine === 'Accepted') {
      return { kicker: 'Complete', title: pathway.placeLine === 'Settled' ? 'Trade settled' : 'Milestones accepted', body: pathway.actorLine };
    }
    return { kicker: 'Status', title: pathway.placeLine, body: pathway.actorLine };
  }
  if (negotiating && !current.action) {
    return { kicker: 'Discussion', title: 'Talk through the terms', body: current.detail };
  }
  if (current.action === 'pay') {
    return { kicker: 'Your action', title: 'Fund the escrow', body: current.detail };
  }
  if (current.action === 'sign-terms') {
    return { kicker: 'Your action', title: 'Review and sign the terms', body: current.detail };
  }
  if (current.action === 'release') {
    return { kicker: 'Your action', title: `${current.title} is ready for your review`, body: current.detail };
  }
  if (current.action === 'evidence') {
    return { kicker: 'Your action', title: current.actionLabel ?? 'Add evidence', body: current.detail };
  }
  if (!current.action && current.id === 'funds') {
    return { kicker: 'Waiting', title: 'Waiting for the importer to fund', body: current.detail };
  }
  if (!current.action && current.id === 'terms') {
    return { kicker: 'Waiting', title: 'Waiting for the other business to sign', body: current.detail };
  }
  return { kicker: current.action ? 'Your action' : 'Status', title: current.title, body: current.detail };
}

function privateRows(view: TradeView): { k: string; v: string }[] {
  if (view.finance.kind === 'bridge') {
    const request = view.finance.request;
    if (!request) {
      return [{ k: 'Private record', v: 'None on this demonstration' }];
    }
    return [
      { k: 'Requested amount', v: usd(request.amountCents) },
      { k: 'Tenor', v: `${request.tenorDays} days` },
      { k: 'Book', v: view.finance.bookFunded ? 'Marked as drawn on this demonstration' : 'Not drawn' },
    ];
  }
  const request = view.finance.request;
  if (!request) {
    return [{ k: 'Private record', v: 'None on this demonstration' }];
  }
  return [
    { k: 'Invoice', v: usd(request.invoiceAmountCents) },
    { k: 'Advance', v: usd(request.advanceAmountCents) },
    { k: 'Early milestones', v: String(view.finance.earlyMilestoneIds.length) },
  ];
}

export function TradeRoom({ tradeId }: { tradeId: string }) {
  const persistent = isPersistentTradeId(tradeId);
  const { token } = usePlatform();
  const local = useTradeStore();
  const server = useServerTrade(persistent ? tradeId : null);
  const store = persistent ? server : local;
  const safePanel = useRef<HTMLElement>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const record = store.trades?.find((trade) => trade.id === tradeId) ?? null;
  const [seeingOther, setSeeingOther] = useState(false);
  const [seeingGuest, setSeeingGuest] = useState(false);
  const [previewGuestId, setPreviewGuestId] = useState('');
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [evidenceMilestoneId, setEvidenceMilestoneId] = useState<string | null>(null);
  const evidenceInput = useRef<HTMLInputElement>(null);
  const [filing, setFiling] = useState(false);
  const [preview, setPreview] = useState<TradeDocument | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState<FundingSource>('balance');
  const [reason, setReason] = useState('');
  const [ruling, setRuling] = useState<RulingKind>('release');
  const [share, setShare] = useState('50');
  const [nextDate, setNextDate] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'thread' | 'activity' | 'documents'>('thread');
  const [wide, setWide] = useState(false);
  const [privateOpen, setPrivateOpen] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestOrg, setGuestOrg] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestAccess, setGuestAccess] = useState<GuestAccess>('view_message');
  const [acknowledged, setAcknowledged] = useState(false);
  const [changeNote, setChangeNote] = useState('');
  const [inspectedId, setInspectedId] = useState<string | null>(null);

  useEffect(() => {
    setSeeingOther(false);
    setSeeingGuest(persistent && server.viewerIsGuest);
    setPreviewGuestId('');
    setDialog(null);
    setPrivateOpen(false);
    setFinanceOpen(false);
    setPanel('thread');
    setInspectedId(null);
    setAcknowledged(false);
    setChangeNote('');
  }, [persistent, server.viewerIsGuest, tradeId]);

  useEffect(() => {
    setWide(window.localStorage.getItem(THREAD_EXPANDED_KEY) === '1');
  }, []);

  if (store.trades == null) {
    return store.error ? <Alert severity="error">{store.error}</Alert> : <PageSkeleton />;
  }

  if (!record) {
    if (store.error) {
      return <Alert severity="error">{store.error}</Alert>;
    }
    return (
      <Stack spacing={2}>
        <Typography>This trade is not in this browser.</Typography>
        <Button component={Link} href="/platform/trades" variant="outlined">
          Back to trades
        </Button>
      </Stack>
    );
  }

  const viewingAs = seeingGuest ? record.yourRole : seeingOther ? otherRole(record.yourRole) : record.yourRole;
  const view = seeingGuest ? projectGuestTradeView(record) : projectTradeView(record, viewingAs);
  const pathwayRaw = persistent ? presentPersistentPathway(tradePathway(view)) : tradePathway(view);
  const pathway = seeingGuest
    ? {
        ...pathwayRaw,
        steps: pathwayRaw.steps.map((step) => ({ ...step, action: null, actionLabel: null })),
      }
    : pathwayRaw;
  const current = pathway.steps.find((step) => step.id === pathway.currentId) ?? null;
  const negotiating = isNegotiation(view);
  const nextAction = actionPanel(pathway, current, negotiating);
  const currentMilestone = view.milestones.find((milestone) => milestone.id === pathway.currentId) ?? null;
  const status = windowStatus(view);
  const statusTone = toneColor(status.tone);
  const legend = escrowLegend(view);
  const segments = escrowSegments(view);
  const rows = privateRows(view);
  const reviewLabel = currentMilestone ? reviewWindowLabel(currentMilestone) : null;
  const reviewPercent = currentMilestone ? reviewWindowPercent(currentMilestone) : null;
  const activity = view.messages.filter((message): message is ChatMessage & { kind: 'system' } => message.kind === 'system');
  const threadView = { ...view, messages: view.messages.filter((message) => message.kind !== 'system') };
  const canDispute = !seeingGuest && currentMilestone?.taskStatus === 'window' && !currentMilestone.windowPassed && !record.frozenAt;
  const previewGuest = record.participants.find((person) => person.id === previewGuestId) ?? null;
  const guestCanAttach = previewGuest?.access === 'view_message_attach';
  const settled = view.memberStatus === 'released' && Boolean(view.settlementConfirmedAt);
  const people = [
    { name: companyName(record, 'importer'), title: 'Importer' },
    { name: companyName(record, 'exporter'), title: 'Exporter' },
    { name: view.reviewerName, title: `Reviewer · ${REVIEWER_KIND_LABEL[view.reviewerKind]}` },
    ...record.participants.map((guest) => ({
      name: guest.name,
      title: `${guest.organization} · ${guest.access === 'view_message_attach' ? 'guest, can attach' : 'guest'}`,
    })),
  ];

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
    if (!current?.action) {
      return;
    }
    if (current.action === 'sign-terms') {
      setAcknowledged(false);
      setChangeNote('');
      setActionError(null);
      setDialog('sign');
      return;
    }
    if (current.action === 'sign-agreement') {
      store.signAgreement(record.id, viewingAs);
      return;
    }
    if (current.action === 'pay' && persistent) {
      safePanel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (current.action === 'pay') {
      setAmount('');
      setSource('balance');
      setActionError(null);
      setDialog('pay');
      return;
    }
    if (current.action === 'evidence') {
      if (current.actionLabel === 'Submit evidence') {
        store.recordEvidence(record.id, current.id);
        return;
      }
      setEvidenceMilestoneId(current.id);
      evidenceInput.current?.click();
      return;
    }
    if (current.action === 'release') {
      store.releaseMilestone(record.id, current.id);
      return;
    }
    if (current.action === 'fee') {
      store.recordReviewerFee(record.id, viewingAs, current.id);
      return;
    }
    if (current.action === 'ruling') {
      setRuling('release');
      setShare('50');
      setActionError(null);
      setDialog('ruling');
    }
  };

  const switchSide = (asImporter: boolean) => {
    setPrivateOpen(false);
    setFinanceOpen(false);
    setSeeingGuest(false);
    setSeeingOther(asImporter ? record.yourRole !== 'importer' : record.yourRole !== 'exporter');
  };

  const toggleWide = () => {
    setWide((value) => {
      const next = !value;
      window.localStorage.setItem(THREAD_EXPANDED_KEY, next ? '1' : '0');
      return next;
    });
  };

  const downloadStatement = () => {
    const lines = [
      'Rheza demonstration statement',
      view.reference,
      view.goods,
      usd(view.amountCents),
      `Fund by ${formatDeadline(view.fundingDeadline)}`,
      `Performance date ${formatDeadline(view.performanceDeadline)}`,
      ...view.milestones.map((milestone) => `${milestone.title}  ${usd(milestone.amountCents)}  ${milestone.taskStatus}`),
      'Private funding is not included. This demonstration did not move funds.',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const anchor = window.document.createElement('a');
    anchor.href = url;
    anchor.download = `${view.reference}-statement.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Stack
      spacing={2.5}
      sx={{
        minWidth: 0,
        pb: 2,
        p: { xs: 1.5, sm: 2.5 },
        borderRadius: '8px',
        bgcolor: WINDOW.canvas,
        color: WINDOW.text,
        fontFamily: 'Inter, sans-serif',
        '& .MuiTypography-root': { color: 'inherit' },
      }}
    >
      <input
        ref={evidenceInput}
        type="file"
        hidden
        onChange={(event) => {
          const files = event.target.files ? Array.from(event.target.files) : [];
          event.target.value = '';
          if (files.length === 0) {
            return;
          }
          store.clearError();
          setPendingFiles(files);
        }}
      />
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

      <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 2 }}>
        <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
          <Button component={Link} href="/platform/trades" variant="text" size="small" sx={{ alignSelf: 'flex-start', minHeight: 32, px: 0, color: WINDOW.muted }}>
            Trades
          </Button>
          <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
            <Typography variant="h4" sx={{ fontSize: { xs: '1.45rem', sm: '1.75rem' }, fontWeight: 500 }}>
              {view.goods}
            </Typography>
            <Chip
              size="small"
              label={status.label}
              sx={{
                color: statusTone.color,
                bgcolor: statusTone.background,
                border: `1px solid ${statusTone.border}`,
              }}
            />
            {persistent ? null : <Chip size="small" variant="outlined" label="Sample walkthrough" />}
          </Stack>
          <Typography sx={{ color: WINDOW.muted, fontVariantNumeric: 'tabular-nums' }}>
            {view.reference} · {seeingGuest ? 'Guest preview' : `${companyName(record, viewingAs)} · ${viewerRoleTitle(viewingAs)}`} · With {companyName(record, otherRole(viewingAs))}
          </Typography>
        </Box>
        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
          {persistent ? null : (
            <Box role="group" aria-label="View as" sx={{ display: 'flex', border: `1px solid ${WINDOW.line}`, borderRadius: '8px', p: '3px', gap: '2px', flexWrap: 'wrap' }}>
              <Button size="small" variant={!seeingGuest && viewingAs === 'importer' ? 'contained' : 'text'} onClick={() => switchSide(true)} sx={{ color: WINDOW.text }}>
                Importer view
              </Button>
              <Button size="small" variant={!seeingGuest && viewingAs === 'exporter' ? 'contained' : 'text'} onClick={() => switchSide(false)} sx={{ color: WINDOW.text }}>
                Exporter view
              </Button>
              <Button
                size="small"
                variant={seeingGuest ? 'contained' : 'text'}
                onClick={() => {
                  setPrivateOpen(false);
                  setFinanceOpen(false);
                  setSeeingGuest(true);
                  setPreviewGuestId((currentId) => currentId || record.participants[0]?.id || '');
                }}
                sx={{ color: WINDOW.text }}
              >
                Guest view
              </Button>
            </Box>
          )}
          {seeingGuest && !persistent ? (
            <TextField
              select
              size="small"
              label="Guest"
              value={previewGuestId}
              onChange={(event) => setPreviewGuestId(event.target.value)}
              sx={{ minWidth: 220, '& .MuiInputBase-root': { color: WINDOW.text } }}
            >
              {record.participants.length === 0 ? <MenuItem value="">No guests yet</MenuItem> : null}
              {record.participants.map((person) => (
                <MenuItem key={person.id} value={person.id}>
                  {person.name} · {person.access === 'view_message_attach' ? 'can attach' : 'view and message'}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <Button variant="outlined" onClick={(event) => setMenuAnchor(event.currentTarget)} sx={{ color: WINDOW.text, borderColor: WINDOW.line }}>
              More
            </Button>
          )}
        </Stack>
      </Box>

      {!view.debtorSignedTermsAt && !view.supplierSignedTermsAt ? (
        <Alert severity="info">
          This is the pre-agreement discussion. Both companies see the same proposal. Funding stays closed until both businesses sign. Nothing is paid from this screen.
        </Alert>
      ) : negotiating ? (
        <Alert severity="warning">
          Awaiting signatures. All tranches stay not funded. Funding is unavailable until both businesses sign.
        </Alert>
      ) : null}
      {record.frozenAt ? (
        <Alert severity="warning">
          The whole trade is frozen in Rheza. This is not an on-chain lock. One business agreeing does not lift it.
          {record.freezeLiftImporterAt ? ` ${companyName(record, 'importer')} has agreed.` : ''}
          {record.freezeLiftExporterAt ? ` ${companyName(record, 'exporter')} has agreed.` : ''}
          {seeingGuest ? null : (
            <Button
              size="small"
              sx={{ ml: 1 }}
              onClick={() => store.agreeToLiftFreeze(record.id, viewingAs)}
              disabled={viewingAs === 'importer' ? Boolean(record.freezeLiftImporterAt) : Boolean(record.freezeLiftExporterAt)}
            >
              Agree to lift the freeze
            </Button>
          )}
        </Alert>
      ) : null}

      <Box component="section" aria-label="Escrow, shared with both sides" sx={{ bgcolor: WINDOW.card, borderRadius: '8px', p: 3, display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 2.5 }}>
          <Box>
            <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: WINDOW.faint }}>
              {negotiating ? 'Proposed amount · USD' : 'Escrow · USD'}
            </Typography>
            <Typography sx={{ fontSize: { xs: '1.6rem', sm: '2rem' }, fontWeight: 500, fontVariantNumeric: 'tabular-nums', color: WINDOW.text }}>
              {usd(view.amountCents)}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3.5 }}>
            {legend.map((item) => {
              const tone = toneColor(item.tone);
              return (
                <Box key={item.label} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 110 }}>
                  <Typography sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: '0.75rem', color: WINDOW.muted }}>
                    <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: item.tone === 'unfunded' ? 'transparent' : tone.bar, border: item.tone === 'unfunded' ? `1px dashed ${WINDOW.faint}` : 'none' }} />
                    {item.label}
                  </Typography>
                  <Typography sx={{ fontWeight: 500, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: WINDOW.text }}>
                    {usd(item.amountCents)}
                  </Typography>
                </Box>
              );
            })}
          </Box>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: `repeat(${Math.max(segments.length, 1)}, minmax(0, 1fr))` }, gap: 0.5 }}>
          {segments.map((segment) => {
            const tone = toneColor(segment.tone);
            return (
              <Box key={segment.id} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                <Box aria-hidden sx={{ height: 10, borderRadius: '3px', bgcolor: tone.bar, border: segment.tone === 'unfunded' ? `1px dashed ${WINDOW.faint}` : 'none', boxSizing: 'border-box' }} />
                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, fontSize: '0.75rem', color: WINDOW.faint }}>
                  <span>{segment.title}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatUsdFromCents(segment.amountCents)}</span>
                </Box>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, pt: 1.75, borderTop: `1px solid ${WINDOW.line}` }}>
          {(
            [
              ['importer', view.debtorSignedTermsAt],
              ['exporter', view.supplierSignedTermsAt],
            ] as const
          ).map(([role, signedAt]) => (
            <Box key={role} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
              <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.muted }}>
                {companyName(record, role)} · commercial signature
              </Typography>
              <Typography sx={{ fontSize: '0.8125rem', color: signedAt ? WINDOW.text : WINDOW.faint, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                {signedAt ? formatWhen(signedAt) : 'Not signed'}
              </Typography>
            </Box>
          ))}
          <Typography sx={{ fontSize: '0.75rem', color: WINDOW.faint }}>
            Terms version {view.termsVersion}.
            {negotiating ? ' Funding is unavailable until both businesses sign.' : ''}
            {current?.id === 'funds' ? ` Shared funding is the remaining amount and the deadline, ${formatDeadline(view.fundingDeadline)}.` : ''}
          </Typography>
          <Typography sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: '0.75rem', color: WINDOW.faint }}>
            Shared record. {companyName(record, otherRole(viewingAs))} sees the same figures. Funds sit in the trade escrow. Rheza does not hold them.
          </Typography>
        </Box>
      </Box>

      {persistent && !seeingGuest && token ? (
        <Box component="section" aria-label="Commercial terms" sx={{ bgcolor: WINDOW.card, borderRadius: '8px', p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5 }}>
            <Typography sx={{ fontSize: '1rem', fontWeight: 500, color: WINDOW.text }}>Commercial terms</Typography>
            <Button size="small" variant="outlined" aria-expanded={termsOpen} onClick={() => setTermsOpen((open) => !open)} sx={{ color: WINDOW.muted, borderColor: WINDOW.line, minHeight: 32 }}>
              {termsOpen ? 'Hide' : 'Edit or sign terms'}
            </Button>
          </Box>
          {termsOpen ? (
            <Box sx={{ bgcolor: 'background.paper', color: 'text.primary', borderRadius: '6px', p: 2, '& .MuiTypography-root': { color: 'inherit' } }}>
              <NegotiationPanel token={token} tradeId={tradeId} onChanged={server.refresh} />
            </Box>
          ) : null}
        </Box>
      ) : null}

      {persistent && !seeingGuest && token && server.detail ? (
        <TradeSafePanel ref={safePanel} token={token} trade={server.detail} onChanged={server.refresh} />
      ) : null}

      {persistent ? <RampRecord tradeId={tradeId} canRecord={!seeingGuest} /> : null}

      <Box component="section" aria-label="Next action" sx={{ border: `1px solid ${WINDOW.held}`, borderRadius: '8px', px: 3, py: 2.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2.5, bgcolor: WINDOW.raised }}>
        <Box sx={{ flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
          <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: WINDOW.heldText }}>
            {nextAction.kicker}
          </Typography>
          <Typography sx={{ fontSize: '1.125rem', fontWeight: 500, color: WINDOW.text }}>
            {nextAction.title}
          </Typography>
          <Typography sx={{ color: WINDOW.muted, maxWidth: '72ch' }}>
            {nextAction.body}
            {current?.id === 'funds' && current.action === 'pay' ? ` Fund by ${formatDeadline(view.fundingDeadline)}.` : ''}
          </Typography>
          {reviewLabel ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mt: 0.75 }}>
              {reviewPercent != null ? (
                <Box aria-hidden sx={{ flex: '0 1 280px', height: 6, borderRadius: '3px', bgcolor: WINDOW.lineSoft, overflow: 'hidden' }}>
                  <Box sx={{ width: `${reviewPercent}%`, height: '100%', bgcolor: WINDOW.amber }} />
                </Box>
              ) : null}
              <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.amber, fontVariantNumeric: 'tabular-nums' }}>{reviewLabel}</Typography>
            </Box>
          ) : null}
        </Box>
        <Stack direction="row" gap={1.25} flexWrap="wrap">
          {canDispute ? (
            <Button
              variant="outlined"
              onClick={() => {
                setReason('');
                setDialog('dispute');
              }}
              sx={{ minHeight: 44, color: WINDOW.text, borderColor: WINDOW.line }}
            >
              Raise a dispute
            </Button>
          ) : null}
          {settled ? (
            <Button variant="contained" onClick={downloadStatement} sx={{ minHeight: 44 }}>
              Download statement
            </Button>
          ) : null}
          {current?.actionLabel ? (
            <Button variant="contained" onClick={runPrimary} sx={{ minHeight: 44 }}>
              {current.actionLabel}
            </Button>
          ) : null}
        </Stack>
      </Box>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2.5, alignItems: 'flex-start', '@media (max-width:1100px)': { flexDirection: 'column' } }}>
        <Box sx={{ flex: wide ? '1 1 420px' : '1.15 1 560px', minWidth: 0, '@media (max-width:1100px)': { width: '100%' } }}>
          {persistent && server.detail?.catalogue ? (
            <CatalogueFlow
              token={token}
              tradeId={tradeId}
              goods={view.goods}
              usdCents={view.amountCents}
              yourRole={record.yourRole}
              catalogue={server.detail.catalogue}
              onChanged={() => server.refresh()}
            />
          ) : (
          <MilestoneRail
            pathway={pathway}
            selectedId={inspectedId ?? current?.id ?? pathway.steps[0]?.id ?? 'terms'}
            onSelect={setInspectedId}
            negotiating={negotiating}
            reviewWindowDays={view.milestones[0]?.disputeWindowDays ?? 7}
          />
          )}
        </Box>
        <Box sx={{ flex: wide ? '1.35 1 520px' : '1 1 400px', minWidth: { xs: 0, md: 380 }, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 2.5, '@media (max-width:1100px)': { width: '100%', minWidth: 0 } }}>
          {seeingGuest ? null : (
          <Box component="section" aria-label="Your funding, private to you" sx={{ border: `1px dashed ${WINDOW.faint}`, borderRadius: '8px', p: 2.25, bgcolor: '#13122E', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Lock size={18} strokeWidth={1.5} aria-hidden />
                <Typography sx={{ fontSize: '1rem', fontWeight: 500, color: WINDOW.text }}>Your funding</Typography>
              </Box>
              <Button
                size="small"
                variant="outlined"
                aria-pressed={privateOpen}
                onClick={() => {
                  setPrivateOpen((open) => {
                    if (open) {
                      setFinanceOpen(false);
                    }
                    return !open;
                  });
                }}
                sx={{ color: WINDOW.muted, borderColor: WINDOW.line, minHeight: 32 }}
              >
                {privateOpen ? 'Hide' : 'Show'}
              </Button>
            </Box>
            <Typography sx={{ fontSize: '0.75rem', color: WINDOW.faint }}>
              Private. Only your business sees this. Never shown to {companyName(record, otherRole(viewingAs))}.
            </Typography>
            {rows.map((row) => (
              <Box key={row.k} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1, borderTop: `1px solid ${WINDOW.lineSoft}`, fontVariantNumeric: 'tabular-nums' }}>
                <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.faint }}>{row.k}</Typography>
                <Typography sx={{ fontSize: '0.8125rem', textAlign: 'right', color: privateOpen ? WINDOW.text : '#6B6B7B', letterSpacing: privateOpen ? 0 : '0.15em' }}>
                  {privateOpen ? row.v : '••••••'}
                </Typography>
              </Box>
            ))}
            {privateOpen ? (
              <Button variant="outlined" onClick={() => setFinanceOpen(true)} sx={{ alignSelf: 'flex-start', minHeight: 44, color: WINDOW.text, borderColor: WINDOW.line }}>
                Review this record
              </Button>
            ) : null}
          </Box>
          )}

          {wide ? null : (
            <TradeDetails
              appearance="window"
              showDocuments={false}
              view={view}
              counterpartyName={record.counterpartyName}
              onAddFiles={() => undefined}
              onOpenDocument={setPreview}
              onDownload={(document) => {
                void download(document);
              }}
              onRemove={() => undefined}
            />
          )}

          <Box component="section" aria-label="Conversation and records" sx={{ bgcolor: WINDOW.card, borderRadius: '8px', display: 'flex', flexDirection: 'column' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1.5, pt: 1.25, borderBottom: `1px solid ${WINDOW.line}` }}>
              <Box role="tablist" sx={{ display: 'flex', gap: 0.5 }}>
                {(
                  [
                    ['thread', `Thread ${threadView.messages.length}`],
                    ['activity', 'Activity'],
                    ['documents', `Documents ${view.documents.length}`],
                  ] as const
                ).map(([id, label]) => {
                  const selected = panel === id;
                  return (
                    <Button
                      key={id}
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setPanel(id)}
                      sx={{
                        minHeight: 40,
                        px: 1.25,
                        color: selected ? WINDOW.text : WINDOW.faint,
                        boxShadow: selected ? `inset 0 -2px 0 ${WINDOW.heldText}` : 'none',
                        borderRadius: 0,
                      }}
                    >
                      {label}
                    </Button>
                  );
                })}
              </Box>
              <Button size="small" variant="outlined" aria-pressed={wide} onClick={toggleWide} sx={{ ml: 'auto', mb: 0.75, color: WINDOW.muted, borderColor: WINDOW.line, minHeight: 32 }}>
                {wide ? 'Collapse' : 'Expand'}
              </Button>
            </Box>

            {panel === 'thread' ? (
              <>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, px: 2.5, py: 1.5, borderBottom: `1px solid ${WINDOW.lineSoft}` }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
                    <Box sx={{ display: 'flex' }}>
                      {people.map((person) => (
                        <Box
                          key={person.title}
                          title={`${person.name} · ${person.title}`}
                          sx={{
                            width: 28,
                            height: 28,
                            borderRadius: '999px',
                            display: 'grid',
                            placeItems: 'center',
                            fontSize: '0.7rem',
                            fontWeight: 600,
                            mr: '-6px',
                            border: `2px solid ${WINDOW.card}`,
                            bgcolor: person.title.includes('guest') ? 'transparent' : person.title.startsWith('Reviewer') ? WINDOW.line : WINDOW.held,
                            color: person.title.includes('guest') ? WINDOW.amber : WINDOW.text,
                            outline: person.title.includes('guest') ? `1px solid ${WINDOW.amber}` : 'none',
                          }}
                        >
                          {initials(person.name)}
                        </Box>
                      ))}
                    </Box>
                    <Typography sx={{ fontSize: '0.75rem', color: WINDOW.faint, ml: 1 }}>
                      {people.length} people · 2 businesses{record.participants.length ? `, ${record.participants.length} guest${record.participants.length === 1 ? '' : 's'}` : ''}, reviewer
                    </Typography>
                  </Box>
                  {seeingGuest ? null : (
                    <Button size="small" onClick={() => setDialog('guest')} sx={{ color: WINDOW.heldText, whiteSpace: 'nowrap' }}>
                      Add people
                    </Button>
                  )}
                </Box>
                <Box sx={{ height: wide ? 760 : 420, minHeight: wide ? 560 : 280 }}>
                  <TradeChat
                    appearance="window"
                    view={threadView}
                    canAttach={!seeingGuest || guestCanAttach}
                    viewingParticipantId={seeingGuest ? previewGuest?.id ?? null : null}
                    onSend={(body) => {
                      if (seeingGuest) {
                        if (!previewGuest) {
                          setActionError('Add a person, then choose that guest. A guest can message. Signing and private funding stay closed.');
                          return false;
                        }
                        return store.sendGuest(record.id, previewGuest.id, body);
                      }
                      return store.send(record.id, viewingAs, body);
                    }}
                    onAttach={(files) => {
                      if (seeingGuest && !guestCanAttach) {
                        setActionError('This guest can view and message. Attaching a document is a separate permission.');
                        return;
                      }
                      const openMilestone = view.milestones.find((milestone) => milestone.taskStatus === 'open');
                      setEvidenceMilestoneId(seeingGuest ? openMilestone?.id ?? null : null);
                      store.clearError();
                      setPendingFiles(files);
                    }}
                    onOpenDocument={openDocument}
                  />
                </Box>
              </>
            ) : null}

            {panel === 'activity' ? (
              <Box sx={{ px: 2.5, pb: 2 }}>
                {activity.length === 0 ? (
                  <Typography sx={{ py: 2, fontSize: '0.8125rem', color: WINDOW.faint }}>No activity yet. Signatures and recorded steps will appear here.</Typography>
                ) : (
                  activity.map((event) => (
                    <Box key={event.id} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.25, borderBottom: `1px solid ${WINDOW.lineSoft}` }}>
                      <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.text }}>{event.body}</Typography>
                      <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.faint, whiteSpace: 'nowrap' }}>{formatWhen(event.at)}</Typography>
                    </Box>
                  ))
                )}
                <Typography sx={{ pt: 1.5, fontSize: '0.75rem', color: WINDOW.faint }}>
                  Signatures, evidence, recorded payments, and releases are logged here and cannot be edited.
                </Typography>
              </Box>
            ) : null}

            {panel === 'documents' ? (
              <Box sx={{ px: 2.5, py: 1.5 }}>
                <DocumentFolder
                  appearance="window"
                  view={view}
                  canAttach={!seeingGuest || guestCanAttach}
                  allowRemove={!seeingGuest}
                  onAdd={(files) => {
                    if (seeingGuest && !guestCanAttach) {
                      setActionError('This guest can view and message. Attaching a document is a separate permission.');
                      return;
                    }
                    const openMilestone = view.milestones.find((milestone) => milestone.taskStatus === 'open');
                    setEvidenceMilestoneId(openMilestone?.id ?? null);
                    store.clearError();
                    setPendingFiles(files);
                  }}
                  onOpen={setPreview}
                  onDownload={(document) => {
                    void download(document);
                  }}
                  onRemove={(documentId) => {
                    void store.removeFile(record.id, viewingAs, documentId);
                  }}
                />
              </Box>
            ) : null}
          </Box>
        </Box>
      </Box>

      <Menu anchorEl={menuAnchor} open={menuAnchor != null} onClose={() => setMenuAnchor(null)}>
        {view.escrowStatus === 'awaiting_funds' ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              store.passFundingDate(record.id);
            }}
          >
            Funding date passed
          </MenuItem>
        ) : null}
        {view.escrowStatus === 'funded' ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              store.passPerformanceDate(record.id);
            }}
          >
            Performance date passed
          </MenuItem>
        ) : null}
        {currentMilestone?.taskStatus === 'window' && !currentMilestone.windowPassed ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              store.passWindow(record.id, currentMilestone.id);
            }}
          >
            Dispute window passed
          </MenuItem>
        ) : null}
        {currentMilestone?.taskStatus === 'disputed' ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              store.passDisputeCap(record.id, currentMilestone.id);
            }}
          >
            Dispute cap passed
          </MenuItem>
        ) : null}
        {canDispute ? (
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
        open={privateOpen && financeOpen}
        view={view}
        onClose={() => setFinanceOpen(false)}
        onRequestBridge={(amountCents, tenorDays) => store.requestImporterBridge(record.id, viewingAs, amountCents, tenorDays)}
        onRequestFactoring={(invoiceAmountCents, advanceAmountCents) =>
          store.requestExporterFactoring(record.id, viewingAs, invoiceAmountCents, advanceAmountCents)
        }
        onFundFromBook={() => {
          store.noteBookFunding(record.id, viewingAs);
        }}
        onTakeEarlyPayment={(milestoneIds) => {
          store.assignEarlyPayment(record.id, viewingAs, milestoneIds);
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
          if (seeingGuest && !guestCanAttach) {
            setActionError('This guest can view and message. Attaching a document is a separate permission.');
            setPendingFiles(null);
            return;
          }
          setFiling(true);
          const pending = items.map((item) => ({ ...item, milestoneId: evidenceMilestoneId }));
          const saving = seeingGuest && previewGuest
            ? store.shareGuestFiles(record.id, previewGuest.id, pending)
            : store.shareFiles(record.id, viewingAs, pending);
          void saving.then((ok) => {
            setFiling(false);
            if (ok) {
              setPendingFiles(null);
            }
          });
        }}
      />
      <DocumentPreviewDialog document={preview} load={store.getFile} onClose={() => setPreview(null)} />

      <Dialog open={dialog === 'sign'} onClose={() => setDialog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Review the terms before you sign</DialogTitle>
        <DialogContent>
          <Stack spacing={1.25} sx={{ pt: 1 }}>
            <Typography color="text.secondary">
              Version {view.termsVersion}. A commercial signature is not a Safe transaction signature and does not move funds.
            </Typography>
            <Typography>Goods · {view.goods}</Typography>
            <Typography>Importer · {companyName(record, 'importer')}</Typography>
            <Typography>Exporter · {companyName(record, 'exporter')}</Typography>
            <Typography>Reviewer · {view.reviewerName}</Typography>
            <Typography>Fund by · {formatDeadline(view.fundingDeadline)}</Typography>
            <Typography>Performance date · {formatDeadline(view.performanceDeadline)}</Typography>
            <Typography sx={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
              Platform fee · {usd(sampleLockFeeCents(view.amountCents))} · {FEE_BEARER_LABEL[view.feeBearer]}
            </Typography>
            {view.milestones.map((milestone) => (
              <Box key={milestone.id} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography>
                  {milestone.title} · {EVIDENCE_LABEL[milestone.evidenceKind]}
                </Typography>
                <Typography sx={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{usd(milestone.amountCents)}</Typography>
              </Box>
            ))}
            <Typography sx={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>Total · {usd(view.amountCents)}</Typography>
            <Typography color="text.secondary">
              The review deadline makes a milestone eligible for acceptance. It does not release funds on chain. A Safe release still needs the required signatures.
            </Typography>
            {view.termsHistory.length > 0 ? (
              <Typography color="text.secondary">
                Earlier versions stay on record. Signing this version does not reuse those signatures.
              </Typography>
            ) : null}
            <FormControlLabel
              control={<Checkbox checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />}
              label="I have reviewed this version."
            />
            <TextField
              label="Propose a change"
              value={changeNote}
              onChange={(event) => setChangeNote(event.target.value)}
              fullWidth
              multiline
              minRows={2}
              helperText="A change starts a new version and needs both businesses to sign again."
            />
            {actionError ? <Alert severity="error">{actionError}</Alert> : null}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Close</Button>
          <Button
            onClick={() => {
              void (async () => {
                const saved = await Promise.resolve(store.proposeTermsChange(record.id, viewingAs, changeNote));
                if (saved) {
                  setDialog(null);
                  setChangeNote('');
                  return;
                }
                setActionError('The new terms version was not saved.');
              })();
            }}
          >
            Propose a change
          </Button>
          <Button
            variant="contained"
            disabled={!acknowledged}
            onClick={() => {
              void (async () => {
                const saved = await Promise.resolve(store.signTerms(record.id, viewingAs));
                if (saved) {
                  setDialog(null);
                  return;
                }
                setActionError('The commercial signature was not saved. It does not sign a Safe transaction.');
              })();
            }}
          >
            Sign the terms
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={dialog === 'guest'}
        onClose={() => setDialog(null)}
        maxWidth="sm"
        fullWidth
        slotProps={{ paper: { sx: { bgcolor: WINDOW.card, color: WINDOW.text, borderRadius: '8px', backgroundImage: 'none' } } }}
      >
        <DialogTitle sx={{ fontSize: '1.375rem', fontWeight: 500 }}>Add people to this trade</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Typography sx={{ color: WINDOW.muted, fontSize: '0.875rem' }}>
              {persistent
                ? 'Anyone outside the two businesses joins as a guest, and both sides are told. Rheza emails the guest a link to this trade when email is set up on this environment. They sign in with that address to see it.'
                : 'People from your business join as members. Anyone else joins as a guest, and both sides are told. This demonstration does not send an email.'}
            </Typography>
            <TextField label="Name" value={guestName} onChange={(event) => setGuestName(event.target.value)} fullWidth />
            <TextField label="Organization" value={guestOrg} onChange={(event) => setGuestOrg(event.target.value)} fullWidth />
            <TextField label="Email" value={guestEmail} onChange={(event) => setGuestEmail(event.target.value)} fullWidth helperText="Optional for someone already on Rheza." />
            <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: WINDOW.faint }}>
              What they can do
            </Typography>
            <RadioGroup value={guestAccess} onChange={(event) => setGuestAccess(event.target.value as GuestAccess)}>
              <FormControlLabel value="view_message" control={<Radio />} label="View and message. Reads the thread and documents, and can post." />
              <FormControlLabel value="view_message_attach" control={<Radio />} label="View, message, and add documents. The trading business still submits evidence." />
            </RadioGroup>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
              <Box sx={{ border: `1px solid ${WINDOW.line}`, borderRadius: '8px', p: 1.5 }}>
                <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: WINDOW.green, mb: 0.75 }}>
                  They will see
                </Typography>
                <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.muted }}>
                  The thread, documents, milestone status, and the escrow total.
                </Typography>
              </Box>
              <Box sx={{ border: `1px dashed ${WINDOW.faint}`, borderRadius: '8px', p: 1.5, bgcolor: '#13122E' }}>
                <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: WINDOW.muted, mb: 0.75 }}>
                  They never see
                </Typography>
                <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.muted }}>
                  How either side is funded, finance terms, or early payment.
                </Typography>
              </Box>
            </Box>
            <Typography sx={{ fontSize: '0.75rem', color: WINDOW.faint }}>
              Guests cannot sign, accept, dispute, or release. Only the two trading businesses can.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)} sx={{ color: WINDOW.text, borderColor: WINDOW.line }}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              void (async () => {
                const saved = await Promise.resolve(store.addParticipant(record.id, {
                  name: guestName,
                  organization: guestOrg,
                  email: guestEmail.trim() || null,
                  access: guestAccess,
                }));
                if (saved) {
                  setGuestName('');
                  setGuestOrg('');
                  setGuestEmail('');
                  setDialog(null);
                  return;
                }
                setActionError('The person was not added.');
              })();
            }}
          >
            Add
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={dialog === 'pay'} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Fund escrow</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              {persistent
                ? 'Escrow funding is a confirmed transfer to the deployed trade Safe. This form does not send that transfer and does not authorize settlement.'
                : 'This updates the trade record. It does not send or lock funds.'}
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
              void (async () => {
                const cents = parseUsdToCents(amount);
                if (!cents) {
                  setActionError('Enter an amount in USD, with up to 2 decimal places.');
                  return;
                }
                const paid = await Promise.resolve(store.recordPayment(record.id, viewingAs, cents, source));
                if (paid) {
                  setDialog(null);
                  return;
                }
                setActionError(persistent
                  ? 'Escrow funding is a confirmed transfer to the deployed trade Safe. This form does not send that transfer and does not authorize settlement.'
                  : 'The payment was not recorded.');
              })();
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
            {persistent
              ? 'This freezes the whole trade in Rheza. It is not an on-chain lock and it does not move funds.'
              : 'This updates the trade record. It does not move funds.'}
          </Typography>
          <TextField label="Reason" value={reason} onChange={(event) => setReason(event.target.value)} fullWidth multiline minRows={3} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              void (async () => {
                if (!currentMilestone) {
                  return;
                }
                await Promise.resolve(store.raiseDispute(record.id, viewingAs, currentMilestone.id, reason));
                setDialog(null);
              })();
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
              {persistent
                ? 'On a shared trade this asks the authorized arbitrator to lift the freeze. It is not a commercial signature, not a Safe signature, and it does not move funds.'
                : 'This is a demonstration record, not an independent ruling and not an arbitrator. It updates this trade and does not move funds.'}
            </Typography>
            <TextField select label="Outcome" value={ruling} onChange={(event) => setRuling(event.target.value as RulingKind)}>
              <MenuItem value="release">Release</MenuItem>
              <MenuItem value="refund">Refund</MenuItem>
              <MenuItem value="split">Split</MenuItem>
            </TextField>
            {ruling === 'split' ? (
              <TextField
                label="Exporter share"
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
              void (async () => {
                if (!currentMilestone) {
                  return;
                }
                const bps = ruling === 'split' ? Number(share) * 100 : null;
                const recorded = await Promise.resolve(store.recordRuling(record.id, currentMilestone.id, ruling, bps));
                if (recorded) {
                  setDialog(null);
                  return;
                }
                setActionError('The decision was not recorded.');
              })();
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
            label="Exporter share"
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
