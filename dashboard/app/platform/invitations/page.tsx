'use client';

import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { PageHeader } from '@/components/native/PageHeader';
import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  acceptWorkspaceInvitation,
  associateWorkspaceBusiness,
  previewWorkspaceInvitation,
  type InvitationPreview,
} from '@/lib/platformApi';

function readFragmentToken(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) {
    return '';
  }
  try {
    return decodeURIComponent(hash);
  } catch {
    return '';
  }
}

export default function InvitationPage() {
  const router = useRouter();
  const { token, accounts, capabilities } = usePlatform();
  const [invitationToken, setInvitationToken] = useState('');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accountId, setAccountId] = useState('');
  const identityApproved = capabilities?.eligibility.personal_identity_capture.status === 'approved';
  const businesses = useMemo(
    () =>
      accounts.filter((account) => {
        const role = account.role.toLowerCase();
        return account.type.toLowerCase() === 'business' && (role === 'owner' || role === 'admin');
      }),
    [accounts],
  );

  useEffect(() => {
    const meta = document.querySelector('meta[name="referrer"]');
    const created = !meta;
    const element = meta ?? document.createElement('meta');
    element.setAttribute('name', 'referrer');
    element.setAttribute('content', 'no-referrer');
    if (created) {
      document.head.appendChild(element);
    }
    setInvitationToken(readFragmentToken());
    return () => {
      if (created) {
        element.remove();
      }
    };
  }, []);

  useEffect(() => {
    if (!token || !invitationToken) {
      return;
    }
    void previewWorkspaceInvitation(token, invitationToken)
      .then((next) => {
        setPreview(next);
        setError(null);
      })
      .catch((cause: unknown) => {
        setPreview(null);
        setError(cause instanceof Error ? cause.message : 'This invitation could not be opened');
      });
  }, [invitationToken, token]);

  useEffect(() => {
    if (!accountId && businesses[0]) {
      setAccountId(businesses[0].account_id);
    }
  }, [accountId, businesses]);

  async function accept() {
    if (!token || !invitationToken || preview?.state !== 'pending') {
      return;
    }
    try {
      const accepted = await acceptWorkspaceInvitation(
        token,
        invitationToken,
        preview.purpose === 'counterparty' ? accountId : null,
      );
      if (preview.purpose === 'counterparty' && accepted.workspace_id && accountId) {
        await associateWorkspaceBusiness(token, accepted.workspace_id, accountId);
      }
      if (accepted.workspace_id) {
        router.push(`/platform/workspaces/${accepted.workspace_id}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The invitation could not be accepted');
    }
  }

  return (
    <Stack spacing={3}>
      <PageHeader title="Invitation" subtitle="Sign in with the account that was invited. No email was sent with this link." />
      {!invitationToken ? (
        <Callout tone="warning" title="Missing invitation">
          This page needs the one-time token in the link. Ask the business for a new invitation if the link was incomplete.
        </Callout>
      ) : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {preview?.state === 'accepted' ? (
        <Callout tone="info" title="Already used">
          This invitation has already been used.
        </Callout>
      ) : null}
      {preview?.state === 'expired' ? (
        <Callout tone="warning" title="Expired">
          This invitation has expired. An admin of the inviting business can create a new link for the same recipient.
        </Callout>
      ) : null}
      {preview?.state === 'revoked' ? (
        <Callout tone="warning" title="Withdrawn">
          An admin withdrew this invitation.
        </Callout>
      ) : null}
      {preview?.state === 'declined' ? (
        <Callout tone="info" title="Declined">
          This invitation was declined.
        </Callout>
      ) : null}
      {preview?.state === 'pending' ? (
        <Stack spacing={2}>
          <Typography>
            {preview.inviting_business_name} invited you. The link expires {new Date(preview.expires_at).toLocaleString()}.
          </Typography>
          {preview.purpose === 'counterparty' ? (
            <Stack spacing={1.5}>
              <Typography>
                Accepting this invitation claims the other side of the workspace for a business you administer. A pending business can join. Personal membership is a separate step and does not represent the business. Company verification is still required before commercial terms can be signed.
              </Typography>
              {businesses.length === 0 ? (
                <Callout
                  tone="warning"
                  title={identityApproved ? 'Create a business first' : 'Person verification is required'}
                  action={
                    <Button component={Link} href={identityApproved ? '/platform/business/apply' : '/platform/you'} variant="outlined">
                      {identityApproved ? 'Create business' : 'Continue verification'}
                    </Button>
                  }
                >
                  {identityApproved
                    ? 'Create a business before claiming this counterparty seat. Company verification is not required to join the workspace.'
                    : 'Complete personal identity verification, then apply for a business, before claiming this counterparty seat.'}
                </Callout>
              ) : (
                <TextField select label="Business" value={accountId} onChange={(event) => setAccountId(event.target.value)} fullWidth>
                  {businesses.map((account) => (
                    <MenuItem key={account.account_id} value={account.account_id}>
                      {account.display_name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <Button variant="contained" onClick={() => void accept()} disabled={businesses.length === 0 || !accountId}>
                Accept as this business
              </Button>
            </Stack>
          ) : (
            <Stack spacing={1.5}>
              <Typography>
                This adds you as a person in the workspace. It does not authorize you to represent either business or to open a trade for them.
              </Typography>
              <Button variant="contained" onClick={() => void accept()} sx={{ alignSelf: { xs: 'stretch', sm: 'flex-start' } }}>
                Accept personal access
              </Button>
            </Stack>
          )}
        </Stack>
      ) : null}
    </Stack>
  );
}
