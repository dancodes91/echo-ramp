'use client';

import { Alert, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';

import {
  useBusinessWallets,
  useEscrowAction,
  useEscrows,
} from '@/lib/query/hooks';
import type { EscrowAgreementRecord } from '@/lib/platformApi';

const STATUS_LABEL: Record<string, string> = {
  created: 'Sending',
  submitted: 'Sending',
  pending_acceptance: 'Waiting for acceptance',
  locked: 'Funds locked',
  fulfillment_pending: 'Delivery confirmed',
  cancellation_pending: 'Cancellation requested',
  completed: 'Complete',
  cancelled: 'Cancelled',
  failed: 'Failed',
  unknown: 'Waiting for N3XT',
};

function feeLabel(cents: string | null): string | null {
  if (!cents || !/^\d+$/.test(cents) || cents === '0') {
    return null;
  }
  const padded = cents.padStart(3, '0');
  const split = padded.length - 2;
  return `Fee USD ${padded.slice(0, split)}.${padded.slice(split)}`;
}

function ourTurn(escrow: EscrowAgreementRecord): 'accept' | 'fulfil' | 'cancel' | null {
  if (escrow.status === 'pending_acceptance' && !escrow.initiated_locally) {
    return 'accept';
  }
  if (escrow.role === 'recipient' && escrow.status === 'locked') {
    return 'fulfil';
  }
  if (escrow.role === 'payer' && escrow.status === 'fulfillment_pending') {
    return 'fulfil';
  }
  if (escrow.status === 'cancellation_pending' && !escrow.cancellation_requested_by_us) {
    return 'cancel';
  }
  return null;
}

export function EscrowRequestsPanel() {
  const wallets = useBusinessWallets();
  const escrows = useEscrows();
  const action = useEscrowAction();
  const [walletRef, setWalletRef] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rows = (escrows.data?.escrows ?? []).filter(
    (escrow) => !['completed', 'cancelled', 'failed'].includes(escrow.status),
  );
  const choices = wallets.data?.wallets ?? [];
  const selectedWallet = walletRef || choices[0]?.ref || '';

  const run = async (escrow: EscrowAgreementRecord, name: 'accept' | 'decline' | 'fulfil' | 'cancel') => {
    setError(null);
    try {
      await action.mutateAsync({
        escrowId: escrow.id,
        action: name,
        wallet_ref: name === 'accept' ? selectedWallet : undefined,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That escrow step was not accepted');
    }
  };

  return (
    <Card>
      <CardContent>
        <Typography sx={{ fontWeight: 700, mb: 1.5 }}>Escrow requests</Typography>
        {error ? (
          <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        ) : null}
        {rows.length === 0 ? (
          <Typography color="text.secondary">No escrow requests.</Typography>
        ) : (
          <Stack spacing={1.5}>
            {choices.length > 1 ? (
              <TextField select label="Wallet" value={selectedWallet} onChange={(event) => setWalletRef(event.target.value)}>
                {choices.map((wallet) => (
                  <MenuItem key={wallet.ref} value={wallet.ref}>
                    {wallet.nickname ?? 'USD wallet'}
                  </MenuItem>
                ))}
              </TextField>
            ) : null}
            {rows.map((escrow) => {
              const turn = ourTurn(escrow);
              const fee = feeLabel(escrow.fee_cents);
              return (
                <Stack key={escrow.id} spacing={0.75} sx={{ py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
                  <Typography sx={{ fontWeight: 700 }}>
                    {escrow.amount} USD · {escrow.counterparty_name ?? 'Business'}
                  </Typography>
                  <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                    {STATUS_LABEL[escrow.status] ?? escrow.status}
                    {escrow.role === 'payer' ? ' · You pay' : ' · You receive'}
                    {fee ? ` · ${fee}` : ''}
                  </Typography>
                  {escrow.role === 'payer' && escrow.status === 'locked' ? (
                    <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                      The other business confirms delivery before the funds can be released.
                    </Typography>
                  ) : null}
                  <Stack direction="row" spacing={1}>
                    {turn === 'accept' ? (
                      <>
                        <Button size="small" variant="contained" disabled={action.isPending} onClick={() => void run(escrow, 'accept')}>
                          Accept
                        </Button>
                        <Button size="small" variant="outlined" disabled={action.isPending} onClick={() => void run(escrow, 'decline')}>
                          Decline
                        </Button>
                      </>
                    ) : null}
                    {turn === 'fulfil' ? (
                      <Button size="small" variant="contained" disabled={action.isPending} onClick={() => void run(escrow, 'fulfil')}>
                        {escrow.role === 'recipient' ? 'Confirm delivery' : 'Release'}
                      </Button>
                    ) : null}
                    {turn === 'cancel' ? (
                      <Button size="small" variant="outlined" disabled={action.isPending} onClick={() => void run(escrow, 'cancel')}>
                        Accept cancellation
                      </Button>
                    ) : null}
                    {escrow.initiated_locally && escrow.status === 'pending_acceptance' ? (
                      <Button size="small" variant="outlined" disabled={action.isPending} onClick={() => void run(escrow, 'cancel')}>
                        Cancel
                      </Button>
                    ) : null}
                  </Stack>
                  {(escrow.status === 'locked' || escrow.status === 'fulfillment_pending') && !escrow.cancellation_requested_by_us ? (
                    <Button size="small" variant="text" disabled={action.isPending} onClick={() => void run(escrow, 'cancel')} sx={{ alignSelf: 'flex-start' }}>
                      Request cancellation
                    </Button>
                  ) : null}
                </Stack>
              );
            })}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
