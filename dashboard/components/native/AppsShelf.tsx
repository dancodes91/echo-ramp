'use client';

import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  Box,
  Button,
  Chip,
  Dialog,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';

const APPS = [
  {
    id: 'aave',
    name: 'Aave',
    blurb: 'Lend and borrow on EVM markets.',
    href: 'https://aave.com',
  },
  {
    id: 'hyperliquid',
    name: 'Hyperliquid',
    blurb: 'Perpetuals on Hyperliquid’s own chain.',
    href: 'https://hyperliquid.xyz',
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
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <Box sx={{ p: 2.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="h6">Apps</Typography>
          <IconButton onClick={onClose} size="small" aria-label="Close">
            <CloseIcon />
          </IconButton>
        </Stack>
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mb: 2 }}>
          DeFi apps need an EVM wallet. Echo’s embedded wallet is XRPL/RLUSD today — waiting on
          Palisade EVM from Ripple.
        </Typography>
        <Stack spacing={1.5}>
          {APPS.map((app) => (
            <Box
              key={app.id}
              sx={{
                p: 2,
                borderRadius: 2,
                bgcolor: 'background.paperElevation',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 2,
                alignItems: 'center',
              }}
            >
              <Box>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography sx={{ fontWeight: 700 }}>{app.name}</Typography>
                  <Chip size="small" label="Coming soon" color="warning" />
                </Stack>
                <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.5 }}>
                  {app.blurb}
                </Typography>
                <Typography color="text.secondary" sx={{ fontSize: '0.75rem', mt: 0.5 }}>
                  Needs EVM wallet
                </Typography>
              </Box>
              <Button
                size="small"
                variant="outlined"
                href={app.href}
                target="_blank"
                rel="noopener noreferrer"
                endIcon={<OpenInNewIcon />}
              >
                Site
              </Button>
            </Box>
          ))}
        </Stack>
      </Box>
    </Dialog>
  );
}
