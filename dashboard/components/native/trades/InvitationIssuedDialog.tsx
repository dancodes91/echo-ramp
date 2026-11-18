'use client';

import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';

export function invitationFragmentLink(token: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/platform/invitations#${encodeURIComponent(token)}`;
}

export function InvitationIssuedDialog({
  token,
  emailSent = false,
  onClose,
}: {
  token: string | null;
  emailSent?: boolean;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const link = token ? invitationFragmentLink(token) : '';

  return (
    <Dialog open={Boolean(token)} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Invitation link</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Typography color="text.secondary">
            {emailSent
              ? 'The invitation was emailed. You can also copy the one-time link now. It will not be shown again, and it is not saved in this browser.'
              : 'No email was sent. Copy this one-time link now and share it yourself. It will not be shown again, and it is not saved in this browser.'}
          </Typography>
          <TextField value={link} fullWidth size="small" slotProps={{ input: { readOnly: true } }} />
          {copied ? <Typography sx={{ fontSize: '0.9rem' }}>Copied.</Typography> : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, flexDirection: { xs: 'column', sm: 'row' }, gap: 1 }}>
        <Button
          variant="contained"
          onClick={() => {
            void navigator.clipboard.writeText(link).then(() => setCopied(true));
          }}
        >
          Copy link
        </Button>
        <Button variant="outlined" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}
