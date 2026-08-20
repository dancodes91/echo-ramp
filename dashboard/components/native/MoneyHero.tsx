'use client';

import { Box, Button, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import type { ReactNode } from 'react';

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  actionHref,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
}) {
  return (
    <Stack spacing={1.5} alignItems="flex-start" sx={{ py: 4, px: 1 }}>
      <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
      {description ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem', maxWidth: 420 }}>
          {description}
        </Typography>
      ) : null}
      {actionLabel && actionHref ? (
        <Button variant="contained" component={Link} href={actionHref}>
          {actionLabel}
        </Button>
      ) : null}
      {actionLabel && onAction && !actionHref ? (
        <Button variant="contained" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </Stack>
  );
}

export function formatMoney(amount: string | null | undefined, currency = 'USD') {
  if (amount == null || amount === '') {
    return '—';
  }
  const value = Number(amount);
  if (!Number.isFinite(value)) {
    return `${amount} ${currency}`;
  }
  return `${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  })} ${currency}`;
}

export function MoneyHero({
  label,
  amount,
  currency,
  subtitle,
  actions,
  icon,
}: {
  label: string;
  amount: string | null | undefined;
  currency?: string;
  subtitle?: string;
  actions?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <Box
      sx={{
        p: 2.5,
        borderRadius: 3,
        bgcolor: 'background.paper',
        border: '1px solid',
        borderColor: 'divider',
        minWidth: 280,
        flex: '1 1 320px',
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        {icon}
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem', fontWeight: 600 }}>
          {label}
        </Typography>
      </Stack>
      <Typography
        variant="h4"
        sx={{
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontVariantNumeric: 'tabular-nums',
          fontWeight: 700,
          letterSpacing: '-0.02em',
        }}
      >
        {formatMoney(amount, currency)}
      </Typography>
      {subtitle ? (
        <Typography color="text.secondary" sx={{ mt: 0.75, fontSize: '0.8rem' }}>
          {subtitle}
        </Typography>
      ) : null}
      {actions ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mt: 2 }}>
          {actions}
        </Stack>
      ) : null}
    </Box>
  );
}
