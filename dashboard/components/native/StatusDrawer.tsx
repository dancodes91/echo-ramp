'use client';

import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  Box,
  Divider,
  Drawer,
  IconButton,
  Link as MuiLink,
  Stack,
  Typography,
} from '@mui/material';

import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import type { PlatformActivityItem } from '@/lib/platformApi';
import { isInFlightStatus } from '@/lib/query/inFlight';
import { useRailOrder } from '@/lib/query/hooks';

import { formatMoney } from './MoneyHero';

export { isInFlightStatus };

function railOrderId(item: PlatformActivityItem | null): string | null {
  if (!item || item.kind !== 'rail_order') {
    return null;
  }
  return item.id.startsWith('rail:') ? item.id.slice(5) : item.id;
}

export function StatusDrawer({
  open,
  onClose,
  item,
}: {
  open: boolean;
  onClose: () => void;
  item: PlatformActivityItem | null;
}) {
  const orderId = open ? railOrderId(item) : null;
  const liveOrder = useRailOrder(orderId);
  if (!item) {
    return null;
  }

  const status = liveOrder.data?.status ?? item.status;
  const amountLabel =
    item.amount != null
      ? `${item.direction === 'out' ? '−' : item.direction === 'in' ? '+' : ''}${formatMoney(
          item.amount,
          item.asset ?? undefined,
        )}`
      : null;

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      PaperProps={{ sx: { width: { xs: '100%', sm: 400 } } }}
    >
      <Box sx={{ p: 2.5, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Box>
          <Typography variant="h6">{item.title}</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: '0.85rem' }}>
            {new Date(item.created_at).toLocaleString()}
          </Typography>
        </Box>
        <IconButton onClick={onClose} size="small" aria-label="Close">
          <CloseIcon />
        </IconButton>
      </Box>
      <Divider />
      <Stack spacing={2} sx={{ p: 2.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography color="text.secondary">Status</Typography>
          <LiveStatusChip status={status} />
        </Stack>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography color="text.secondary">Type</Typography>
          <Typography sx={{ textTransform: 'capitalize' }}>{item.kind.replace(/_/g, ' ')}</Typography>
        </Stack>
        {amountLabel ? (
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography color="text.secondary">Amount</Typography>
            <Typography sx={{ fontFamily: 'ui-monospace, monospace', fontWeight: 700 }}>
              {amountLabel}
            </Typography>
          </Stack>
        ) : null}
        {item.counterparty_label ? (
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography color="text.secondary">Counterparty</Typography>
            <Typography>{item.counterparty_label}</Typography>
          </Stack>
        ) : null}
        {item.reference ? (
          <Box>
            <Typography color="text.secondary" sx={{ fontSize: '0.75rem', mb: 0.5 }}>
              Reference
            </Typography>
            <Typography sx={{ fontFamily: 'ui-monospace, monospace', wordBreak: 'break-all' }}>
              {item.reference}
            </Typography>
          </Box>
        ) : null}
        {item.explorer_url ? (
          <MuiLink
            href={item.explorer_url}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
          >
            View on explorer <OpenInNewIcon sx={{ fontSize: 16 }} />
          </MuiLink>
        ) : null}
        {isInFlightStatus(status) ? (
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            This item is still in progress. Status refreshes every few seconds while it is open.
          </Typography>
        ) : null}
      </Stack>
    </Drawer>
  );
}
