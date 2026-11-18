'use client';

import { Alert, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { formatUsdFromCents } from '@/lib/trades/model';
import { pathwayForServerTrade } from '@/lib/trades/server-pathway';
import {
  financialEligibilityLabel,
  verificationLabel,
} from '@/lib/business-standing';
import {
  createWorkspace,
  listWorkspaceTrades,
  listWorkspaces,
  readWorkspace,
  type ServerTradeSummary,
} from '@/lib/platformApi';

import { InvitationIssuedDialog } from './InvitationIssuedDialog';

type WorkspaceCard = {
  id: string;
  status: string;
  counterpartyName: string;
  counterpartyVerification?: 'unverified' | 'kyb_verified';
  counterpartyFinancialAccess?: 'unavailable' | 'eligible';
  trades: ServerTradeSummary[];
};

export function WorkspacePanel() {
  const { token, activeAccount } = usePlatform();
  const selectedBusiness = activeAccount?.type.toLowerCase() === 'business' ? activeAccount : null;
  const [cards, setCards] = useState<WorkspaceCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [issuedEmailSent, setIssuedEmailSent] = useState(false);

  const refresh = useCallback(async () => {
    if (!token || !selectedBusiness) {
      setCards([]);
      return;
    }
    setLoading(true);
    try {
      const response = await listWorkspaces(token);
      const next = await Promise.all(
        response.workspaces.map(async (workspace) => {
          const [detail, trades] = await Promise.all([
            readWorkspace(token, workspace.id).catch(() => null),
            listWorkspaceTrades(token, workspace.id).catch(() => ({ trades: [] as ServerTradeSummary[] })),
          ]);
          const counterpartyName = detail?.workspace.counterparty?.display_name ?? 'Waiting for the other business';
          return {
            id: workspace.id,
            status: detail?.workspace.status ?? workspace.status,
            counterpartyName,
            counterpartyVerification: detail?.workspace.counterparty?.verification,
            counterpartyFinancialAccess: detail?.workspace.counterparty?.financial_access,
            trades: trades.trades,
          };
        }),
      );
      setCards(next);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The workspace list could not be loaded');
    } finally {
      setLoading(false);
    }
  }, [selectedBusiness, token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function create() {
    if (!token || !selectedBusiness) {
      return;
    }
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(address)) {
      setError('Enter the counterparty email.');
      return;
    }
    try {
      const created = await createWorkspace(token, {
        account_id: selectedBusiness.account_id,
        counterparty_email: address,
      });
      setEmail('');
      setDialogOpen(false);
      setError(null);
      if (created.invitation_token) {
        setIssuedEmailSent(created.email_sent);
        setIssuedToken(created.invitation_token);
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The workspace could not be created');
    }
  }

  if (!selectedBusiness) {
    return (
      <Stack spacing={1.5} sx={{ p: 2, borderRadius: '8px', border: '1px solid', borderColor: 'divider' }}>
        <Typography sx={{ fontWeight: 700 }}>Shared workspaces</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          Select a business before opening a workspace. A pending business can collaborate here. A personal account cannot represent a business.
        </Typography>
        <Button component={Link} href="/platform/access" variant="contained" sx={{ alignSelf: { xs: 'stretch', sm: 'flex-start' } }}>
          Create or select business
        </Button>
      </Stack>
    );
  }

  return (
    <Stack spacing={1.5}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} justifyContent="space-between" alignItems={{ sm: 'center' }}>
        <Typography sx={{ fontWeight: 700 }}>Shared workspaces</Typography>
        <Button variant="contained" onClick={() => setDialogOpen(true)}>
          New workspace
        </Button>
      </Stack>
      <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
        A workspace is between two businesses. Opening it shows only the trades you are allowed to read.
      </Typography>
      {error ? (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : null}
      {loading ? <Typography color="text.secondary">Loading workspaces.</Typography> : null}
      {cards.length === 0 && !loading ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          No shared workspaces yet.
        </Typography>
      ) : null}
      {cards.map((workspace) => (
        <Stack
          key={workspace.id}
          component={Link}
          href={`/platform/workspaces/${workspace.id}`}
          spacing={1}
          sx={{
            p: 2,
            textDecoration: 'none',
            color: 'inherit',
            borderRadius: '8px',
            border: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.paper',
            '&:hover': { borderColor: 'primary.main' },
          }}
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} justifyContent="space-between">
            <Typography sx={{ fontWeight: 700 }}>{workspace.counterpartyName}</Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {workspace.counterpartyVerification ? (
                <Chip size="small" label={verificationLabel(workspace.counterpartyVerification)} />
              ) : null}
              {workspace.counterpartyFinancialAccess ? (
                <Chip size="small" label={financialEligibilityLabel(workspace.counterpartyFinancialAccess)} />
              ) : null}
              <Chip size="small" label={workspace.status.replaceAll('_', ' ')} />
            </Stack>
          </Stack>
          {workspace.trades.length === 0 ? (
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              No trades to open.
            </Typography>
          ) : (
            workspace.trades.map((trade) => {
              const pathway = pathwayForServerTrade(trade);
              return (
                <Stack key={trade.id} spacing={0.25}>
                  <Typography sx={{ fontSize: '0.9rem', fontVariantNumeric: 'tabular-nums' }}>
                    {trade.reference} · USD {formatUsdFromCents(trade.usd_cents)} · {trade.commercial_phase.replaceAll('_', ' ')} · {trade.escrow_status.replaceAll('_', ' ')}
                  </Typography>
                  <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
                    {pathway.actorLine}
                  </Typography>
                </Stack>
              );
            })
          )}
        </Stack>
      ))}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>New workspace</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 1 }}>
            <Typography color="text.secondary">
              Invite the other business by email. Rheza emails the invitation when email is set up on this environment, and you also get a one-time link to copy.
            </Typography>
            <TextField
              label="Counterparty email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              fullWidth
              size="small"
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={() => void create()}>
            Create workspace
          </Button>
        </DialogActions>
      </Dialog>
      <InvitationIssuedDialog token={issuedToken} emailSent={issuedEmailSent} onClose={() => setIssuedToken(null)} />
    </Stack>
  );
}
