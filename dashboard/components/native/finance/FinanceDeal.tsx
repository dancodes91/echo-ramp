'use client';

import {
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

import { PageHeader } from '@/components/native/PageHeader';
import { PageSkeleton } from '@/components/system/QueryState';
import { formatDue } from '@/lib/finance/display';
import {
  CHECK_LABEL,
  DEAL_STATUS_LABEL,
  PHASE_LABEL,
  amountOwed,
  feeTakenOffAdvance,
  projectFinanceView,
  subtractCents,
  type Facility,
} from '@/lib/finance/model';
import { useFinanceStore } from '@/lib/finance/use-finance';
import { formatUsdFromCents, parseUsdToCents } from '@/lib/trades/model';

import { useFinancePreview } from './FinancePreview';

function usd(cents: string): string {
  return `USD ${formatUsdFromCents(cents)}`;
}

export function FinanceDeal({ dealId }: { dealId: string }) {
  const store = useFinanceStore();
  const { role } = useFinancePreview();

  if (store.book == null) {
    return <PageSkeleton />;
  }

  const view = projectFinanceView(store.book, role);
  const facility = view.facilities.find((item) => item.id === dealId) ?? null;
  const stored = store.book.facilities.some((item) => item.id === dealId);
  const buyerName = store.book.ledgers.find((ledger) => ledger.id === facility?.ledgerId)?.buyerName ?? 'Counterparty';

  return (
    <Stack spacing={2}>
      <Button component={Link} href="/platform/finance" variant="text" sx={{ alignSelf: 'flex-start', px: 0 }}>
        Finance
      </Button>
      {facility ? (
        <DealBody
          facility={facility}
          buyerName={buyerName}
          collateralCents={store.book.collateralCents}
          onTick={(key) => store.tick(facility.id, key)}
          onDraw={() => store.draw(facility.id)}
          onCollect={(amountCents) => store.collect(facility.id, amountCents)}
          onDue={() => store.passDue(facility.id)}
          onDefault={() => store.markDefault(facility.id)}
          onShip={() => store.ship(facility.id)}
        />
      ) : (
        <PageHeader
          title="Finance"
          subtitle={stored && role === 'buyer' ? 'This draw stays on the supplier side.' : 'This deal is not in the sample book.'}
        />
      )}
    </Stack>
  );
}

function DealBody({
  facility,
  buyerName,
  collateralCents,
  onTick,
  onDraw,
  onCollect,
  onDue,
  onDefault,
  onShip,
}: {
  facility: Facility;
  buyerName: string;
  collateralCents: string;
  onTick: (key: Facility['checks'][number]['key']) => void;
  onDraw: () => void;
  onCollect: (amountCents: string) => string | null;
  onDue: () => void;
  onDefault: () => void;
  onShip: () => void;
}) {
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const owed = amountOwed(facility);
  const still = subtractCents(owed, facility.collectedCents);
  const open = facility.status === 'paid_out' || facility.status === 'repaying' || facility.status === 'late';
  const primary =
    facility.status === 'ready'
      ? 'Record the draw'
      : facility.phase === 'pre_shipment' && open
        ? 'Goods have shipped'
        : open
          ? 'Record a payment'
          : null;

  return (
    <Stack spacing={1.5} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 320px' }, gap: 1.5 }}>
      <Stack spacing={1.5}>
        <PageHeader
          title={facility.reference}
          subtitle={`${buyerName} · ${PHASE_LABEL[facility.phase]}`}
          actions={<Chip size="small" label={DEAL_STATUS_LABEL[facility.status]} />}
        />
        <Box sx={cardSx}>
          <Typography sx={{ mb: 1, fontSize: '0.8125rem', fontWeight: 600 }}>Checklist</Typography>
          {facility.checks.map((item) => (
            <Stack key={item.key} direction="row" alignItems="center" spacing={1}>
              <Checkbox
                size="small"
                checked={item.done}
                disabled={item.done || facility.status === 'closed' || facility.status === 'defaulted'}
                onChange={() => onTick(item.key)}
                inputProps={{ 'aria-label': CHECK_LABEL[item.key] }}
              />
              <Typography sx={{ fontSize: '0.875rem' }}>{CHECK_LABEL[item.key]}</Typography>
            </Stack>
          ))}
        </Box>
        <Box sx={cardSx}>
          <Typography sx={{ mb: 1, fontSize: '0.8125rem', fontWeight: 600 }}>History</Typography>
          <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>
            {DEAL_STATUS_LABEL[facility.status]} · updated {facility.updatedAt.slice(0, 10)}
          </Typography>
          {facility.status === 'defaulted' ? (
            <Typography sx={{ pt: 1, fontSize: '0.8125rem' }}>
              Shortfall {usd(still)}. Taken first from what is still due to the supplier, then from the locked deposit of{' '}
              {usd(collateralCents)}.
            </Typography>
          ) : null}
        </Box>
      </Stack>
      <Box sx={cardSx}>
        <Typography sx={{ mb: 1, fontSize: '0.8125rem', fontWeight: 600 }}>Amounts</Typography>
        <Amount label="Advance" value={usd(facility.advanceCents)} />
        <Amount label="Sample fee" value={usd(facility.feeCents)} />
        {feeTakenOffAdvance(facility.phase) ? (
          <Amount label="Paid to the supplier" value={usd(subtractCents(facility.advanceCents, facility.feeCents))} />
        ) : (
          <Amount label="Amount due" value={usd(owed)} />
        )}
        <Amount label="Recorded" value={usd(facility.collectedCents)} />
        <Amount label="Still owed" value={usd(still)} />
        <Amount label="Due" value={formatDue(facility.dueOn)} />
        {primary ? (
          <Button
            variant="contained"
            fullWidth
            sx={{ mt: 1.5 }}
            onClick={() => {
              if (primary === 'Record the draw') {
                onDraw();
              } else if (primary === 'Goods have shipped') {
                onShip();
              } else {
                setAmount('');
                setPayOpen(true);
              }
            }}
          >
            {primary}
          </Button>
        ) : (
          <Typography sx={{ pt: 1, fontSize: '0.8125rem', color: 'text.secondary' }}>
            Tick the rows this deal asks for.
          </Typography>
        )}
        <Button variant="text" size="small" sx={{ mt: 0.5, px: 0 }} onClick={(event) => setMenuAnchor(event.currentTarget)}>
          More
        </Button>
        <Menu anchorEl={menuAnchor} open={menuAnchor != null} onClose={() => setMenuAnchor(null)}>
          {open ? (
            <MenuItem
              onClick={() => {
                setMenuAnchor(null);
                onDue();
              }}
            >
              Due date passed
            </MenuItem>
          ) : null}
          {open || facility.status === 'defaulted' ? (
            <MenuItem
              onClick={() => {
                setMenuAnchor(null);
                onDefault();
              }}
            >
              Record a default
            </MenuItem>
          ) : null}
          {facility.phase === 'pre_shipment' ? (
            <MenuItem
              onClick={() => {
                setMenuAnchor(null);
                onShip();
              }}
            >
              Goods have shipped
            </MenuItem>
          ) : null}
          {open && primary !== 'Record a payment' ? (
            <MenuItem
              onClick={() => {
                setMenuAnchor(null);
                setAmount('');
                setPayOpen(true);
              }}
            >
              Record a payment
            </MenuItem>
          ) : null}
        </Menu>
      </Box>
      <Dialog open={payOpen} onClose={() => setPayOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Record a payment</DialogTitle>
        <DialogContent>
          <TextField
            label="Amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            fullWidth
            sx={{ mt: 1 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start">USD</InputAdornment> } }}
            helperText={`Still owed ${usd(still)}.`}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPayOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              const cents = parseUsdToCents(amount);
              if (!cents) {
                return;
              }
              onCollect(cents);
              setPayOpen(false);
            }}
          >
            Record
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

const cardSx = {
  p: 1.5,
  borderRadius: '8px',
  border: '1px solid',
  borderColor: 'divider',
  bgcolor: 'background.paper',
} as const;

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" gap={2} sx={{ py: 0.5 }}>
      <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: '0.8125rem', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Stack>
  );
}
