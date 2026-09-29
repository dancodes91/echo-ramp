'use client';

import CloseIcon from '@mui/icons-material/Close';
import { Box, Divider, Drawer, IconButton, Typography } from '@mui/material';

import { RailOrderReceipt } from '@/components/native/RailOrderReceipt';
import { ReceiptCard } from '@/components/system/ReceiptCard';
import type { PlatformActivityItem } from '@/lib/platformApi';
import { isInFlightStatus } from '@/lib/query/inFlight';
import { useRailOrder } from '@/lib/query/hooks';

import { portalActivityKind, portalActivityTitle, portalAssetSuffix } from '@/lib/portal-language';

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
  const amountSuffix = portalAssetSuffix(item.asset);
  const amountLabel =
    item.amount != null
      ? `${item.direction === 'out' ? '−' : item.direction === 'in' ? '+' : ''}${formatMoney(
          item.amount,
          amountSuffix || undefined,
        )}`
      : '';

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      PaperProps={{ sx: { width: { xs: '100%', sm: 420 } } }}
    >
      <Box sx={{ p: 2.5, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Box>
          <Typography variant="h6">{portalActivityTitle(item)}</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: '0.85rem' }}>
            {new Date(item.created_at).toLocaleString()}
          </Typography>
        </Box>
        <IconButton onClick={onClose} size="small" aria-label="Close">
          <CloseIcon />
        </IconButton>
      </Box>
      <Divider />
      <Box sx={{ p: 2.5 }}>
        {liveOrder.data ? (
          <RailOrderReceipt order={liveOrder.data} />
        ) : (
          <ReceiptCard
            title="Receipt"
            status={status}
            rows={[
              { label: 'Type', value: portalActivityKind(item.kind) },
              { label: 'Amount', value: amountLabel },
              { label: 'Counterparty', value: item.counterparty_label ?? '' },
              { label: 'Reference', value: item.reference ?? '', copy: true },
            ]}
            explorerUrl={item.explorer_url}
          />
        )}
      </Box>
    </Drawer>
  );
}
