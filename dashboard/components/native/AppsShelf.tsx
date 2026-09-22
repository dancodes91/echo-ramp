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
    blurb: 'Collect fiat through the rail you pick.',
  },
  {
    href: '/platform/cash-out',
    name: 'Cash out',
    blurb: 'Send USDC out through a corridor.',
  },
  {
    href: '/platform/corridors',
    name: 'Corridors',
    blurb: 'Africa, Brazil, India, and majors — you choose the rail.',
  },
  {
    href: '/platform/move',
    name: 'Send',
    blurb: 'Move USDC from your Rheza wallet.',
  },
  {
    href: '/platform/cash',
    name: 'Cash account',
    blurb: 'Named USD details when the programme is live.',
  },
  {
    href: '/platform/connections',
    name: 'Connections',
    blurb: 'Per-rail status. A pending rail does not block another.',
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
          Shortcuts into Rheza’s payment rail. Yield and trading apps are not part of this product.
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
