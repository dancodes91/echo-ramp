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
import type { ReactNode } from 'react';

const TRADE = [
  {
    id: 'hyperliquid',
    name: 'Hyperliquid',
    blurb: 'Perpetuals. Connect your Echo EVM wallet when you are ready.',
    href: 'https://app.hyperliquid.xyz',
  },
];

const YIELD = [
  {
    id: 'aave',
    name: 'Aave',
    blurb: 'Lend and borrow on EVM markets. In-app flow comes after wallet + funding.',
    href: 'https://app.aave.com',
  },
  {
    id: 'curve',
    name: 'Curve',
    blurb: 'Stable-swap pools. Placeholder until Interest/Yield is wired in-app.',
    href: 'https://curve.fi',
  },
  {
    id: 'kiln',
    name: 'Kiln',
    blurb: 'Staking / validator yield. Contact path, not a ramp.',
    href: 'https://www.kiln.fi',
  },
  {
    id: 'nexo',
    name: 'Nexo',
    blurb: 'CeFi yield. Placeholder only.',
    href: 'https://nexo.com',
  },
];

const TREASURY = [
  {
    id: 'digital-vega',
    name: 'Digital Vega',
    blurb: 'Treasury FX options — an app, not a cheap conversion rail.',
    href: 'https://digitalvega.com',
  },
];

function AppRow({
  name,
  blurb,
  href,
  evmReady,
}: {
  name: string;
  blurb: string;
  href: string;
  evmReady: boolean;
}) {
  return (
    <Box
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
          <Typography sx={{ fontWeight: 700 }}>{name}</Typography>
          <Chip
            size="small"
            label={evmReady ? 'Wallet ready' : 'Needs EVM wallet'}
            color={evmReady ? 'success' : 'default'}
          />
        </Stack>
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.5 }}>
          {blurb}
        </Typography>
      </Box>
      <Button
        size="small"
        variant="outlined"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        endIcon={<OpenInNewIcon />}
      >
        Open
      </Button>
    </Box>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Box>
      <Typography sx={{ fontWeight: 700, fontSize: '0.75rem', letterSpacing: '0.06em', mb: 1 }}>
        {title.toUpperCase()}
      </Typography>
      <Stack spacing={1.5}>{children}</Stack>
    </Box>
  );
}

export function AppsShelf({
  open,
  onClose,
  evmReady = false,
}: {
  open: boolean;
  onClose: () => void;
  evmReady?: boolean;
}) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <Box sx={{ p: 2.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="h6">Apps</Typography>
          <IconButton onClick={onClose} size="small" aria-label="Close">
            <CloseIcon />
          </IconButton>
        </Stack>
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mb: 2 }}>
          {evmReady
            ? 'Your Echo EVM wallet is registered. These are deep links for now — Echo does not hold the keys.'
            : 'Create a Privy EVM wallet on Crypto first. Apps use that address; they are not the ramp.'}
        </Typography>
        <Stack spacing={2.5}>
          <Section title="Trade">
            {TRADE.map((app) => (
              <AppRow key={app.id} {...app} evmReady={evmReady} />
            ))}
          </Section>
          <Section title="Interest / Yield">
            {YIELD.map((app) => (
              <AppRow key={app.id} {...app} evmReady={evmReady} />
            ))}
          </Section>
          <Section title="Treasury">
            {TREASURY.map((app) => (
              <AppRow key={app.id} {...app} evmReady={evmReady} />
            ))}
          </Section>
        </Stack>
      </Box>
    </Dialog>
  );
}
