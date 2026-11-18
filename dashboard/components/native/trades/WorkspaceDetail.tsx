'use client';

import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { PageHeader } from '@/components/native/PageHeader';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { financialEligibilityLabel, verificationLabel } from '@/lib/business-standing';
import { formatUsdFromCents, parseUsdToCents } from '@/lib/trades/model';
import { pathwayForServerTrade } from '@/lib/trades/server-pathway';
import {
  createWorkspaceTrade,
  inviteToWorkspace,
  listWorkspaceMessages,
  listWorkspaceTrades,
  postWorkspaceMessage,
  readWorkspace,
  renewWorkspaceInvitation,
  type ServerTradeSummary,
  type WorkspaceConversationMessage,
  type WorkspaceDetail as WorkspaceDetailRecord,
} from '@/lib/platformApi';

import { InvitationIssuedDialog } from './InvitationIssuedDialog';

export function WorkspaceDetail({ workspaceId }: { workspaceId: string }) {
  const { token, accounts } = usePlatform();
  const [workspace, setWorkspace] = useState<WorkspaceDetailRecord | null>(null);
  const [trades, setTrades] = useState<ServerTradeSummary[]>([]);
  const [messages, setMessages] = useState<WorkspaceConversationMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [tradeOpen, setTradeOpen] = useState(false);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [issuedEmailSent, setIssuedEmailSent] = useState(false);
  const [tradeDraft, setTradeDraft] = useState({
    goods: '',
    amount: '',
    reference: '',
    reviewer: '',
    role: 'importer' as 'importer' | 'exporter',
  });

  const load = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      const [detail, tradeList, conversation] = await Promise.all([
        readWorkspace(token, workspaceId),
        listWorkspaceTrades(token, workspaceId),
        listWorkspaceMessages(token, workspaceId),
      ]);
      setWorkspace(detail.workspace);
      setTrades(tradeList.trades);
      setMessages(conversation.messages);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This workspace could not be loaded');
    }
  }, [token, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const representsBusiness = Boolean(
    workspace &&
      accounts.some(
        (account) =>
          account.account_id === workspace.initiator.account_id ||
          account.account_id === workspace.counterparty?.account_id,
      ),
  );

  async function sendMessage() {
    if (!token) {
      return;
    }
    const body = draft.trim();
    if (!body) {
      return;
    }
    try {
      await postWorkspaceMessage(token, workspaceId, body);
      setDraft('');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The message could not be sent');
    }
  }

  async function invite() {
    if (!token) {
      return;
    }
    const address = inviteEmail.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(address)) {
      setError('Enter an email address.');
      return;
    }
    try {
      const created = await inviteToWorkspace(token, workspaceId, { counterparty_email: address });
      setInviteEmail('');
      setInviteOpen(false);
      if (created.invitation_token) {
        setIssuedEmailSent(created.email_sent);
        setIssuedToken(created.invitation_token);
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The invitation could not be created');
    }
  }

  async function renew(invitationId: string) {
    if (!token) {
      return;
    }
    try {
      const created = await renewWorkspaceInvitation(token, workspaceId, invitationId);
      if (created.invitation_token) {
        setIssuedEmailSent(created.email_sent);
        setIssuedToken(created.invitation_token);
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A new invitation could not be created');
    }
  }

  async function startTrade() {
    if (!token) {
      return;
    }
    const cents = parseUsdToCents(tradeDraft.amount);
    if (!cents || !tradeDraft.goods.trim() || !tradeDraft.reference.trim() || !tradeDraft.reviewer.trim()) {
      setError('Enter the goods, a USD amount, a reference, and the reviewer.');
      return;
    }
    try {
      await createWorkspaceTrade(token, workspaceId, {
        role: tradeDraft.role,
        goods: tradeDraft.goods.trim(),
        usd_cents: cents,
        reference: tradeDraft.reference.trim(),
        reviewer_name: tradeDraft.reviewer.trim(),
        milestones: [{ title: 'Order agreed', usd_cents: cents, evidence_kind: 'acceptance' }],
      });
      setTradeDraft({ goods: '', amount: '', reference: '', reviewer: '', role: tradeDraft.role });
      setTradeOpen(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The trade could not be opened');
    }
  }

  const counterparty = workspace?.counterparty?.display_name ?? 'Waiting for the other business';

  return (
    <Stack spacing={3}>
      <PageHeader
        title={counterparty}
        subtitle={workspace ? `Workspace ${workspace.status.replaceAll('_', ' ')}` : 'Shared workspace'}
        actions={
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {representsBusiness ? (
              <Button variant="contained" onClick={() => setTradeOpen(true)}>
                New trade
              </Button>
            ) : null}
            {workspace?.your_role === 'admin' ? (
              <Button variant="outlined" onClick={() => setInviteOpen(true)}>
                Invite people
              </Button>
            ) : null}
          </Stack>
        }
      />
      {workspace?.counterparty ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Chip size="small" label={verificationLabel(workspace.counterparty.verification)} />
          <Chip size="small" label={financialEligibilityLabel(workspace.counterparty.financial_access)} />
        </Stack>
      ) : null}
      {error ? (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : null}
      {workspace ? (
        <Stack spacing={1}>
          <Typography sx={{ fontWeight: 700 }}>Businesses</Typography>
          <Typography>{workspace.initiator.display_name}</Typography>
          <Typography color="text.secondary">{counterparty}</Typography>
        </Stack>
      ) : null}
      <Stack spacing={1}>
        <Typography sx={{ fontWeight: 700 }}>Members</Typography>
        {workspace?.members.map((member) => (
          <Stack key={member.user_id} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
            <Chip size="small" label={member.role} />
            <Typography sx={{ fontSize: '0.9rem' }}>
              {member.represents_business
                ? 'Authorized on one of the two businesses.'
                : 'Personal workspace access. This does not authorize them to represent a business.'}
            </Typography>
          </Stack>
        ))}
      </Stack>
      <Stack spacing={1.5}>
        <Typography sx={{ fontWeight: 700 }}>Workspace conversation</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          This conversation belongs to the business relationship. Each trade keeps its own thread.
        </Typography>
        {messages.length === 0 ? (
          <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
            No messages yet.
          </Typography>
        ) : (
          messages.map((message) => (
            <Stack key={message.id} spacing={0.25} sx={{ p: 1.5, borderRadius: '8px', bgcolor: 'background.paper' }}>
              <Typography>{message.body}</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                {new Date(message.created_at).toLocaleString()}
              </Typography>
            </Stack>
          ))
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField
            label="Message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            fullWidth
            size="small"
          />
          <Button variant="contained" onClick={() => void sendMessage()}>
            Send
          </Button>
        </Stack>
      </Stack>
      <Stack spacing={1.5}>
        <Typography sx={{ fontWeight: 700 }}>Trades</Typography>
        {trades.length === 0 ? (
          <Stack spacing={1} sx={{ p: 2, borderRadius: '8px', border: '1px solid', borderColor: 'divider' }}>
            <Typography color="text.secondary">No trades to open yet.</Typography>
            {representsBusiness ? (
              <Button variant="contained" onClick={() => setTradeOpen(true)} sx={{ alignSelf: { xs: 'stretch', sm: 'flex-start' } }}>
                New trade
              </Button>
            ) : (
              <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
                Personal membership does not open a trade for a business.
              </Typography>
            )}
          </Stack>
        ) : (
          trades.map((trade) => {
            const pathway = pathwayForServerTrade(trade);
            return (
              <Stack
                key={trade.id}
                component={Link}
                href={`/platform/trades/${trade.id}`}
                spacing={0.5}
                sx={{
                  p: 2,
                  textDecoration: 'none',
                  color: 'inherit',
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: 'divider',
                }}
              >
                <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {trade.reference} · USD {formatUsdFromCents(trade.usd_cents)}
                </Typography>
                <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
                  {trade.commercial_phase.replaceAll('_', ' ')} · {trade.escrow_status.replaceAll('_', ' ')}
                </Typography>
                <Typography sx={{ fontSize: '0.95rem' }}>{pathway.actorLine}</Typography>
              </Stack>
            );
          })
        )}
      </Stack>
      {workspace?.your_role === 'admin' && workspace.invitations ? (
        <Stack spacing={1}>
          <Typography sx={{ fontWeight: 700 }}>Invitations</Typography>
          {workspace.invitations.length === 0 ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              No invitations on this workspace.
            </Typography>
          ) : (
            workspace.invitations.map((invitation) => (
              <Stack key={invitation.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                <Typography sx={{ fontSize: '0.9rem' }}>
                  {invitation.purpose === 'counterparty' ? 'Counterparty' : 'Person'} · {invitation.state}
                  {invitation.email ? ` · ${invitation.email}` : ''}
                </Typography>
                {invitation.state === 'expired' || invitation.state === 'revoked' ? (
                  <Button variant="outlined" onClick={() => void renew(invitation.id)}>
                    New invitation
                  </Button>
                ) : null}
              </Stack>
            ))
          )}
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            A replacement keeps the same recipient and purpose. The previous link is not shown again. Rheza emails the new link when email is set up on this environment.
          </Typography>
        </Stack>
      ) : null}
      <Dialog open={inviteOpen} onClose={() => setInviteOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Invite people</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 1 }}>
            <Typography color="text.secondary">
              This invites a person into the workspace. It does not make them a representative of either business. Rheza emails the invitation when email is set up on this environment.
            </Typography>
            <TextField label="Email" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} fullWidth size="small" />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setInviteOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={() => void invite()}>
            Create link
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={tradeOpen} onClose={() => setTradeOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>New trade</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 1 }}>
            <Typography color="text.secondary">
              This creates a persistent trade for the two businesses. It is separate from the browser demonstration.
            </Typography>
            <TextField
              select
              label="Your side"
              size="small"
              value={tradeDraft.role}
              onChange={(event) => setTradeDraft({ ...tradeDraft, role: event.target.value as 'importer' | 'exporter' })}
            >
              <MenuItem value="importer">Importer</MenuItem>
              <MenuItem value="exporter">Exporter</MenuItem>
            </TextField>
            <TextField label="Goods" size="small" value={tradeDraft.goods} onChange={(event) => setTradeDraft({ ...tradeDraft, goods: event.target.value })} />
            <TextField label="USD amount" size="small" value={tradeDraft.amount} onChange={(event) => setTradeDraft({ ...tradeDraft, amount: event.target.value })} />
            <TextField label="Reference" size="small" value={tradeDraft.reference} onChange={(event) => setTradeDraft({ ...tradeDraft, reference: event.target.value })} />
            <TextField label="Reviewer" size="small" value={tradeDraft.reviewer} onChange={(event) => setTradeDraft({ ...tradeDraft, reviewer: event.target.value })} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setTradeOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={() => void startTrade()}>
            Create trade
          </Button>
        </DialogActions>
      </Dialog>
      <InvitationIssuedDialog token={issuedToken} emailSent={issuedEmailSent} onClose={() => setIssuedToken(null)} />
    </Stack>
  );
}
