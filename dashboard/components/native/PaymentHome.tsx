'use client';

import { Box, Button, Stack, Typography } from '@mui/material';
import Link from 'next/link';

export function ReadinessMeter({
  tone,
  label,
  detail,
  href,
  actionLabel,
}: {
  tone: 'success' | 'warning' | 'error';
  label: string;
  detail: string;
  href?: string;
  actionLabel?: string;
}) {
  const color = tone === 'success' ? 'success.main' : tone === 'warning' ? 'warning.main' : 'error.main';

  return (
    <Box
      sx={{
        px: 2.5,
        py: 1.75,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
      }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        alignItems={{ xs: 'flex-start', sm: 'center' }}
        justifyContent="space-between"
      >
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.35 }}>
            <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
            <Typography color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em', fontSize: '0.7rem' }}>
              NEXT STEP
            </Typography>
          </Stack>
          <Typography sx={{ fontWeight: 700 }}>{label}</Typography>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            {detail}
          </Typography>
        </Box>
        {href && actionLabel ? (
          <Button variant="contained" component={Link} href={href}>
            {actionLabel}
          </Button>
        ) : null}
      </Stack>
    </Box>
  );
}

export function MetricTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Box
      sx={{
        p: 2.75,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        minWidth: 0,
        height: '100%',
      }}
    >
      <Typography color="text.secondary" sx={{ fontWeight: 600, fontSize: '0.8rem' }}>
        {label}
      </Typography>
      <Typography
        sx={{
          mt: 1,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontVariantNumeric: 'tabular-nums',
          fontWeight: 700,
          fontSize: '1.25rem',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {value}
      </Typography>
      {hint ? (
        <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: '0.8rem' }}>
          {hint}
        </Typography>
      ) : null}
    </Box>
  );
}

export function QuickActions({
  payDisabled,
  moneyDisabled,
  receiveDisabled,
  onAddMoney,
  onCashOut,
  onReceive,
}: {
  payDisabled?: boolean;
  moneyDisabled?: boolean;
  receiveDisabled?: boolean;
  onAddMoney: () => void;
  onCashOut: () => void;
  onReceive: () => void;
}) {
  return (
    <Stack direction="row" spacing={1.25} flexWrap="wrap" useFlexGap>
      <Button variant="contained" onClick={onAddMoney} disabled={moneyDisabled}>
        Add money
      </Button>
      <Button
        variant="outlined"
        component={Link}
        href="/platform/move"
        disabled={payDisabled}
        onClick={(event) => {
          if (payDisabled) {
            event.preventDefault();
          }
        }}
      >
        Send
      </Button>
      <Button variant="outlined" onClick={onCashOut} disabled={payDisabled}>
        Cash out
      </Button>
      <Button variant="outlined" onClick={onReceive} disabled={receiveDisabled}>
        Receive
      </Button>
    </Stack>
  );
}
