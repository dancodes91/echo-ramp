'use client';

import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';

import { financialEligibilityLabel, verificationLabel } from '@/lib/business-standing';
import {
  deployServerTradeSafe,
  proposeServerTerms,
  readServerTrade,
  recordServerFunding,
  recordServerSafeSigners,
  signServerTerms,
  type ServerTradeDetail,
} from '@/lib/platformApi';
import { formatUsdFromCents, parseUsdToCents } from '@/lib/trades/model';

const EVIDENCE = ['bill_of_lading', 'shipment', 'inspection', 'delivery', 'acceptance'] as const;

type DraftMilestone = {
  title: string;
  amount: string;
  evidence: (typeof EVIDENCE)[number];
  windowDays: 7 | 14;
};

function plainUsd(cents: string): string {
  const digits = cents.split('.')[0]?.replace(/\D/g, '') || '0';
  const padded = digits.padStart(3, '0');
  return `${padded.slice(0, -2)}.${padded.slice(-2)}`;
}

function evidenceKind(value: string): (typeof EVIDENCE)[number] {
  return (EVIDENCE as readonly string[]).includes(value) ? value as (typeof EVIDENCE)[number] : 'acceptance';
}

export function NegotiationPanel({ token, tradeId }: { token: string; tradeId: string }) {
  const [trade, setTrade] = useState<ServerTradeDetail | null>(null);
  const [note, setNote] = useState('');
  const [goods, setGoods] = useState('');
  const [amount, setAmount] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [fundingDeadline, setFundingDeadline] = useState('');
  const [performanceDeadline, setPerformanceDeadline] = useState('');
  const [milestones, setMilestones] = useState<DraftMilestone[]>([
    { title: 'Order agreed', amount: '', evidence: 'acceptance', windowDays: 7 },
  ]);
  const [owners, setOwners] = useState(['', '', '']);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await readServerTrade(token, tradeId);
    const current = response.trade.terms_versions[response.trade.terms_versions.length - 1];
    setTrade(response.trade);
    if (current) {
      setGoods(current.body.goods);
      setAmount(formatUsdFromCents(current.body.usd_cents));
      setReviewer(current.body.reviewer_name);
      setFundingDeadline(current.body.funding_deadline ?? '');
      setPerformanceDeadline(current.body.performance_deadline ?? '');
      setMilestones(current.body.milestones.map((milestone) => ({
        title: milestone.title,
        amount: plainUsd(milestone.usd_cents),
        evidence: evidenceKind(milestone.evidence_kind),
        windowDays: milestone.dispute_window_days === 14 ? 14 : 7,
      })));
    }
  }, [token, tradeId]);

  useEffect(() => {
    void load().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The terms could not be loaded.'));
  }, [load]);

  async function sign() {
    const current = trade?.terms_versions[trade.terms_versions.length - 1];
    if (!current) return;
    setError(null);
    try {
      const signed = await signServerTerms(token, tradeId, current.id);
      setMessage(signed.effective
        ? 'Both businesses signed this version. It is now the effective terms. This is not a Safe transaction signature.'
        : 'Your commercial signature is recorded on this version only. The other business still has to sign it.');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The signature was not recorded.');
    }
  }

  async function propose() {
    const cents = parseUsdToCents(amount.replace(/,/g, ''));
    if (!cents || !note.trim() || !goods.trim() || !reviewer.trim()) {
      setError('Enter a note, the goods, the reviewer, and the USD amount.');
      return;
    }
    const parsedMilestones = milestones.map((milestone) => {
      const milestoneCents = parseUsdToCents(milestone.amount.replace(/,/g, ''));
      return milestoneCents
        ? {
            title: milestone.title.trim() || 'Milestone',
            usd_cents: milestoneCents,
            evidence_kind: milestone.evidence,
            dispute_window_days: milestone.windowDays,
          }
        : null;
    });
    if (parsedMilestones.some((milestone) => milestone === null)) {
      setError('Enter each milestone amount in USD.');
      return;
    }
    setError(null);
    try {
      await proposeServerTerms(token, tradeId, {
        note: note.trim(),
        goods: goods.trim(),
        usd_cents: cents,
        reviewer_name: reviewer.trim(),
        funding_deadline: fundingDeadline || null,
        performance_deadline: performanceDeadline || null,
        milestones: parsedMilestones.filter((milestone): milestone is NonNullable<typeof milestone> => milestone !== null),
      });
      setNote('');
      setMessage('A new terms version is open. Earlier signatures stay on their own versions.');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The revision was not saved.');
    }
  }

  async function recordFunding() {
    if (!trade) return;
    setError(null);
    try {
      await recordServerFunding(token, tradeId, trade.usd_cents.split('.')[0] ?? trade.usd_cents);
      setMessage('This records an application amount. It is not escrow funding. Only a confirmed transfer to the deployed trade Safe funds escrow or authorizes settlement.');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The funding record was not saved.');
    }
  }

  async function saveSigners() {
    setError(null);
    try {
      await recordServerSafeSigners(token, tradeId, [owners[0] ?? '', owners[1] ?? '', owners[2] ?? '']);
      setMessage('Three signer addresses are recorded. The Safe is not deployed yet.');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The signer addresses were not saved.');
    }
  }

  async function deploy() {
    setError(null);
    try {
      const result = await deployServerTradeSafe(token, tradeId);
      setMessage(result.safe_id
        ? 'The trade Safe record was created. Deployment still needs the Sepolia RPC, and this does not sign a Safe transaction.'
        : 'The signer check completed.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The Safe was not deployed.');
    }
  }

  const current = trade?.terms_versions[trade.terms_versions.length - 1];
  const ownVerification = trade?.your_role === 'exporter'
    ? trade.exporter_verification
    : trade?.your_role === 'importer'
      ? trade.importer_verification
      : undefined;
  const ownFinancial = trade?.your_role === 'exporter'
    ? trade.exporter_financial_access
    : trade?.your_role === 'importer'
      ? trade.importer_financial_access
      : undefined;
  const canSignTerms = ownVerification === 'kyb_verified';
  const canMoveMoney = ownFinancial === 'eligible';

  return (
    <Stack spacing={1} sx={{ pl: 1, borderLeft: '2px solid', borderColor: 'divider' }}>
      <Typography sx={{ fontSize: '0.85rem', fontWeight: 700 }}>Commercial terms</Typography>
      {trade?.terms_versions.map((version) => (
        <Typography key={version.id} sx={{ fontSize: '0.8rem' }} color="text.secondary">
          Version {version.version}
          {version.id === trade.effective_terms_version_id ? ' · effective' : ''}
          {version.locked_at ? ' · locked' : ' · open'}
          {version.importer_signed_at ? ' · importer signed' : ''}
          {version.exporter_signed_at ? ' · exporter signed' : ''}
        </Typography>
      ))}
      {message ? <Alert severity="info">{message}</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      <Button variant="contained" onClick={() => void sign()} disabled={!current || Boolean(current.locked_at) || !canSignTerms}>
        Sign this version
      </Button>
      {!canSignTerms ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          {verificationLabel(ownVerification)} businesses can prepare terms. Binding signatures wait for KYB verification.
        </Typography>
      ) : null}
      <TextField label="Revision note" size="small" value={note} onChange={(event) => setNote(event.target.value)} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField label="Goods" size="small" value={goods} onChange={(event) => setGoods(event.target.value)} />
        <TextField label="USD amount" size="small" value={amount} onChange={(event) => setAmount(event.target.value)} />
        <TextField label="Reviewer" size="small" value={reviewer} onChange={(event) => setReviewer(event.target.value)} />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField label="Funding deadline (UTC date)" size="small" value={fundingDeadline} onChange={(event) => setFundingDeadline(event.target.value)} placeholder="YYYY-MM-DD" />
        <TextField label="Performance deadline (UTC date)" size="small" value={performanceDeadline} onChange={(event) => setPerformanceDeadline(event.target.value)} placeholder="YYYY-MM-DD" />
      </Stack>
      <Stack spacing={1}>
        {milestones.map((milestone, index) => (
          <Stack key={index} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField
              label={`Milestone ${index + 1}`}
              size="small"
              value={milestone.title}
              onChange={(event) => setMilestones((currentMilestones) => currentMilestones.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item))}
            />
            <TextField
              label="USD"
              size="small"
              value={milestone.amount}
              onChange={(event) => setMilestones((currentMilestones) => currentMilestones.map((item, itemIndex) => itemIndex === index ? { ...item, amount: event.target.value } : item))}
            />
            <TextField
              select
              label="Evidence"
              size="small"
              value={milestone.evidence}
              onChange={(event) => setMilestones((currentMilestones) => currentMilestones.map((item, itemIndex) => itemIndex === index ? { ...item, evidence: evidenceKind(event.target.value) } : item))}
            >
              {EVIDENCE.map((kind) => <MenuItem key={kind} value={kind}>{kind.replaceAll('_', ' ')}</MenuItem>)}
            </TextField>
            <TextField
              select
              label="Review window"
              size="small"
              value={String(milestone.windowDays)}
              onChange={(event) => setMilestones((currentMilestones) => currentMilestones.map((item, itemIndex) => itemIndex === index ? { ...item, windowDays: event.target.value === '14' ? 14 : 7 } : item))}
            >
              <MenuItem value="7">7 days</MenuItem>
              <MenuItem value="14">14 days</MenuItem>
            </TextField>
          </Stack>
        ))}
        <Stack direction="row" spacing={1}>
          <Button
            variant="text"
            disabled={milestones.length >= 4}
            onClick={() => setMilestones((currentMilestones) => [...currentMilestones, { title: '', amount: '', evidence: 'acceptance', windowDays: 7 }])}
          >
            Add milestone
          </Button>
          <Button
            variant="text"
            disabled={milestones.length <= 1}
            onClick={() => setMilestones((currentMilestones) => currentMilestones.slice(0, -1))}
          >
            Remove last milestone
          </Button>
        </Stack>
      </Stack>
      <Button variant="outlined" onClick={() => void propose()}>Propose a new version</Button>
      {trade?.escrow_status === 'awaiting_funds' ? (
        <Button variant="outlined" onClick={() => void recordFunding()} disabled={!canMoveMoney}>Record funding for the effective terms</Button>
      ) : null}
      {!canMoveMoney ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          {financialEligibilityLabel(ownFinancial)}. New Safe and escrow actions stay closed. This does not describe N3XT, Lydiam, or live escrow.
        </Typography>
      ) : null}
      {trade?.effective_terms_version_id ? (
        <Stack spacing={1}>
          <Typography sx={{ fontSize: '0.8rem' }} color="text.secondary">
            Three Safe signer addresses. The third address is not a business member and is not an arbitrator.
          </Typography>
          {owners.map((owner, index) => (
            <TextField
              key={index}
              label={index === 2 ? 'Third signer' : index === 0 ? 'Importer signer' : 'Exporter signer'}
              size="small"
              value={owner}
              onChange={(event) => setOwners((currentOwners) => currentOwners.map((value, item) => item === index ? event.target.value : value))}
            />
          ))}
          <Button variant="outlined" onClick={() => void saveSigners()} disabled={!canMoveMoney}>Save signer addresses</Button>
          <Button variant="outlined" onClick={() => void deploy()} disabled={!canMoveMoney}>Prepare the trade Safe</Button>
        </Stack>
      ) : null}
    </Stack>
  );
}
