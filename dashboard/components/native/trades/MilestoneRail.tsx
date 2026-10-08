'use client';

import { Box, Chip, Stack, Typography } from '@mui/material';

import { EVIDENCE_LABEL, formatUsdFromCents, type MilestoneTaskStatus, type TradeView } from '@/lib/trades/model';

const TASK_LABEL: Record<MilestoneTaskStatus, string> = {
  open: 'Open',
  window: 'Window',
  disputed: 'Disputed',
  released: 'Released',
  refunded: 'Refunded',
  ruled: 'Ruled',
};

export function MilestoneRail({
  view,
  selectedId,
  onSelect,
}: {
  view: TradeView;
  selectedId: string | null;
  onSelect: (milestoneId: string) => void;
}) {
  return (
    <Stack spacing={1} sx={{ p: 1.5 }}>
      <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'text.secondary' }}>Milestones</Typography>
      {view.milestones.map((milestone) => {
        const selected = milestone.id === selectedId;
        return (
          <Box
            key={milestone.id}
            component="button"
            type="button"
            onClick={() => onSelect(milestone.id)}
            sx={{
              textAlign: 'left',
              cursor: 'pointer',
              p: 1.25,
              borderRadius: '8px',
              border: '1px solid',
              borderColor: selected ? 'primary.main' : 'divider',
              bgcolor: 'background.paper',
              color: 'inherit',
            }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
              <Typography sx={{ fontSize: '0.875rem', fontWeight: 600 }}>{milestone.title}</Typography>
              <Chip size="small" label={TASK_LABEL[milestone.taskStatus]} />
            </Stack>
            <Typography sx={{ mt: 0.5, fontSize: '0.75rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
              USD {formatUsdFromCents(milestone.amountCents)} · {EVIDENCE_LABEL[milestone.evidenceKind]} · {milestone.disputeWindowDays}{' '}
              day window
            </Typography>
          </Box>
        );
      })}
    </Stack>
  );
}
