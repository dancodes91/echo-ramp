'use client';

import { Alert, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { formatUsdFromCents, parseUsdToCents } from '@/lib/trades/model';
import { pathwayForServerTrade } from '@/lib/trades/server-pathway';
import { NegotiationPanel } from '@/components/native/trades/NegotiationPanel';
import {
  acceptWorkspaceInvitation,
  createWorkspace,
  createWorkspaceTrade,
  declineWorkspaceInvitation,
  inviteToWorkspace,
  listWorkspaces,
  listWorkspaceTrades,
  readServerTrade,
  type ServerTradeParticipant,
  type ServerTradeSummary,
  type ServerWorkspace,
} from '@/lib/platformApi';

type IssuedInvite = { workspaceId: string; token: string };

export function WorkspacePanel() {
  const { token, accounts, activeAccount } = usePlatform();
  const [workspaces, setWorkspaces] = useState<ServerWorkspace[]>([]);
  const [trades, setTrades] = useState<ServerTradeSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [invitationToken, setInvitationToken] = useState('');
  const [issued, setIssued] = useState<IssuedInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [people, setPeople] = useState<ServerTradeParticipant[]>([]);
  const [included, setIncluded] = useState<string[]>([]);
  const [draft, setDraft] = useState({
    goods: '',
    amount: '',
    reference: '',
    reviewer: '',
    role: 'importer' as 'importer' | 'exporter',
  });

  const business = accounts.find(
    (account) => account.type === 'business' && account.account_id === activeAccount?.account_id,
  ) ?? accounts.find((account) => account.type === 'business');

  const refresh = useCallback(async () => {
    if (!token) {
      setWorkspaces([]);
      return;
    }
    setLoading(true);
    try {
      const response = await listWorkspaces(token);
      setWorkspaces(response.workspaces);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The workspace list could not be loaded');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function openWorkspace(workspaceId: string) {
    if (!token) return;
    setSelectedId(workspaceId);
    setPeople([]);
    setIncluded([]);
    try {
      const response = await listWorkspaceTrades(token, workspaceId);
      setTrades(response.trades);
      setError(null);
    } catch (cause) {
      setTrades([]);
      setError(cause instanceof Error ? cause.message : 'Those trades could not be loaded');
    }
  }

  async function sendInvite(workspaceId?: string) {
    if (!token || !business) {
      setError('A business account is required before a workspace invitation.');
      return;
    }
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(address)) {
      setError('Enter the counterparty email.');
      return;
    }
    try {
      const created = workspaceId
        ? await inviteToWorkspace(token, workspaceId, { counterparty_email: address })
        : await createWorkspace(token, { account_id: business.account_id, counterparty_email: address });
      const nextWorkspaceId = workspaceId ?? ('workspace' in created ? created.workspace.id : '');
      const nextToken = 'invitation_token' in created ? created.invitation_token : null;
      if (nextToken) {
        setIssued({ workspaceId: nextWorkspaceId, token: nextToken });
      }
      setEmail('');
      setError(null);
      await refresh();
      if (nextWorkspaceId) {
        await openWorkspace(nextWorkspaceId);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The invitation could not be created');
    }
  }

  async function respond(decision: 'accept' | 'decline') {
    if (!token) return;
    const value = invitationToken.trim();
    if (!value) return;
    try {
      if (decision === 'accept') {
        await acceptWorkspaceInvitation(token, value, business?.account_id ?? null);
      } else {
        await declineWorkspaceInvitation(token, value);
      }
      setInvitationToken('');
      setError(null);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The invitation could not be updated');
    }
  }

  async function preparePeople() {
    if (!token || trades.length === 0) {
      setPeople([]);
      return;
    }
    try {
      const response = await readServerTrade(token, trades[0].id);
      setPeople(response.trade.participants);
      setIncluded(response.trade.participants.map((person) => person.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The existing people could not be loaded');
    }
  }

  async function startTrade() {
    if (!token || !selectedId) return;
    const cents = parseUsdToCents(draft.amount);
    if (!cents || !draft.goods.trim() || !draft.reference.trim() || !draft.reviewer.trim()) {
      setError('Enter the goods, a USD amount, a reference, and the reviewer.');
      return;
    }
    const participants = people
      .filter((person) => included.includes(person.id) && (person.user_id || person.email))
      .map((person) => ({
        user_id: person.user_id,
        email: person.email,
        name: person.name,
        organization: person.organization,
        access: person.access,
      }));
    try {
      await createWorkspaceTrade(token, selectedId, {
        role: draft.role,
        goods: draft.goods.trim(),
        usd_cents: cents,
        reference: draft.reference.trim(),
        reviewer_name: draft.reviewer.trim(),
        milestones: [{ title: 'Order agreed', usd_cents: cents, evidence_kind: 'acceptance' }],
        participants,
      });
      setDraft({ goods: '', amount: '', reference: '', reviewer: '', role: draft.role });
      setError(null);
      await openWorkspace(selectedId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The trade could not be opened');
    }
  }

  return (
    <Stack spacing={1.5} sx={{ p: 2, borderRadius: '8px', border: '1px solid', borderColor: 'divider' }}>
      <Typography sx={{ fontWeight: 600 }}>Shared workspaces</Typography>
      <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
        Two businesses share one workspace. A person invited here can join without a signature. Opening one trade does not open the next. Email is not sent from this screen.
      </Typography>
      {error ? (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : null}
      {!token ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          Sign in to use a shared workspace. The demonstration trades below stay in this browser.
        </Typography>
      ) : null}
      {loading ? <Typography color="text.secondary">Loading workspaces.</Typography> : null}
      {workspaces.map((workspace) => (
        <Button key={workspace.id} variant={selectedId === workspace.id ? 'contained' : 'text'} onClick={() => void openWorkspace(workspace.id)} sx={{ justifyContent: 'flex-start' }}>
          {workspace.status} · {workspace.counterparty_account_id ? 'Counterparty joined' : 'Waiting for the other business'}
        </Button>
      ))}
      {selectedId ? (
        <Stack spacing={1}>
          {trades.map((trade) => {
            const pathway = pathwayForServerTrade(trade);
            return (
              <Stack key={trade.id} spacing={0.25}>
                <Typography sx={{ fontSize: '0.9rem', fontVariantNumeric: 'tabular-nums' }}>
                  {trade.reference} · {trade.goods} · USD {formatUsdFromCents(trade.usd_cents)} · {trade.commercial_phase.replace(/_/g, ' ')}
                </Typography>
                <Typography sx={{ fontWeight: 700, fontSize: '0.95rem' }}>{pathway.placeLine}</Typography>
                <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>{pathway.actorLine}</Typography>
                <Button component={Link} href={`/platform/trades/${trade.id}`} variant="text" sx={{ alignSelf: 'flex-start', px: 0 }}>
                  Open trade window
                </Button>
                {token ? <NegotiationPanel token={token} tradeId={trade.id} /> : null}
              </Stack>
            );
          })}
          {trades.length === 0 ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              No trades in this workspace are visible to you.
            </Typography>
          ) : null}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField select label="Your side" size="small" value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value as 'importer' | 'exporter' })}>
              <MenuItem value="importer">Importer</MenuItem>
              <MenuItem value="exporter">Exporter</MenuItem>
            </TextField>
            <TextField label="Goods" size="small" value={draft.goods} onChange={(event) => setDraft({ ...draft, goods: event.target.value })} />
            <TextField label="USD amount" size="small" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} />
            <TextField label="Reference" size="small" value={draft.reference} onChange={(event) => setDraft({ ...draft, reference: event.target.value })} />
            <TextField label="Reviewer" size="small" value={draft.reviewer} onChange={(event) => setDraft({ ...draft, reviewer: event.target.value })} />
          </Stack>
          <Button variant="text" onClick={() => void preparePeople()} disabled={trades.length === 0}>
            Offer people from the existing trade
          </Button>
          {people.map((person) => (
            <FormControlLabel
              key={person.id}
              control={
                <Checkbox
                  checked={included.includes(person.id)}
                  onChange={(event) => {
                    setIncluded((current) =>
                      event.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id),
                    );
                  }}
                />
              }
              label={`${person.name} · ${person.organization} · ${person.access === 'view_message_attach' ? 'can attach' : 'view and message'}. No signature is copied.`}
            />
          ))}
          <Button variant="outlined" onClick={() => void startTrade()}>
            Start another trade
          </Button>
        </Stack>
      ) : null}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField label="Counterparty email" value={email} onChange={(event) => setEmail(event.target.value)} size="small" />
        <Button variant="outlined" onClick={() => void sendInvite(selectedId ?? undefined)}>
          {selectedId ? 'Invite into this workspace' : 'Open a workspace'}
        </Button>
      </Stack>
      {issued ? (
        <Alert severity="info">
          Invitation token for this workspace. Email was not sent. Share it once with the other business: {issued.token}
        </Alert>
      ) : null}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField label="Invitation token" value={invitationToken} onChange={(event) => setInvitationToken(event.target.value)} size="small" />
        <Button variant="contained" onClick={() => void respond('accept')}>
          Accept
        </Button>
        <Button variant="outlined" onClick={() => void respond('decline')}>
          Decline
        </Button>
      </Stack>
    </Stack>
  );
}
