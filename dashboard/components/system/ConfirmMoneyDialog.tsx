'use client';

import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';

export type ConfirmMoneyRow = {
  label: string;
  value: string;
};

export function ConfirmMoneyDialog({
  open,
  title = 'Review this payment',
  description = 'Check the amount, rail, and destination before you continue. This cannot be undone from Rheza.',
  rows,
  confirmLabel = 'Confirm',
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title?: string;
  description?: string;
  rows: ConfirmMoneyRow[];
  confirmLabel?: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          {description}
        </Typography>
        <Stack spacing={1.5}>
          {rows.map((row) => (
            <Stack
              key={row.label}
              direction="row"
              justifyContent="space-between"
              gap={2}
              sx={{ py: 1, borderBottom: '1px solid', borderColor: 'divider' }}
            >
              <Typography color="text.secondary">{row.label}</Typography>
              <Typography
                sx={{
                  fontWeight: 700,
                  textAlign: 'right',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {row.value}
              </Typography>
            </Stack>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <Button variant="outlined" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={onConfirm} disabled={busy}>
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
