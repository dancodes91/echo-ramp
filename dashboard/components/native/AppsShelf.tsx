'use client';

import CloseIcon from '@mui/icons-material/Close';
import {
  Box,
  Button,
  Dialog,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import Link from 'next/link';

const SHORTCUTS = [
  {
    href: '/platform/add-money',
    name: 'Add money',
    blurb: 'Collect through the payment method you choose.',
  },
  {
    href: '/platform/cash-out',
    name: 'Cash out',
    blurb: 'Pay out through a country or a bank.',
  },
  {
    href: '/platform/corridors',
    name: 'Payments',
    blurb: 'Africa, Brazil, India, and a later international account.',
  },
  {
    href: '/platform/move',
    name: 'Send',
    blurb: 'Send a payment from this account.',
  },
  {
    href: '/platform/cash',
    name: 'Named account',
    blurb: 'Deposit details when a named account is open.',
  },
  {
    href: '/platform/connections',
    name: 'Connections',
    blurb: 'Named account and last-mile tools. A pending method does not block another.',
  },
];

export function AppsShelf({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <Box sx={{ p: 2.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="h6">Payments</Typography>
          <IconButton onClick={onClose} size="small" aria-label="Close">
            <CloseIcon />
          </IconButton>
        </Stack>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Shortcuts for this account. Interest and trading are not part of this product.
        </Typography>
        <Stack spacing={1.5}>
          {SHORTCUTS.map((item) => (
            <Box
              key={item.href}
              sx={{
                p: 2.25,
                borderRadius: 2,
                bgcolor: 'background.paperElevation',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 2,
                alignItems: 'center',
              }}
            >
              <Box>
                <Typography sx={{ fontWeight: 700 }}>{item.name}</Typography>
                <Typography color="text.secondary" sx={{ mt: 0.5 }}>
                  {item.blurb}
                </Typography>
              </Box>
              <Button
                variant="outlined"
                component={Link}
                href={item.href}
                onClick={onClose}
              >
                Open
              </Button>
            </Box>
          ))}
        </Stack>
      </Box>
    </Dialog>
  );
}
