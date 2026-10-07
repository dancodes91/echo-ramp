'use client';

import { Box, Button, Stack, Typography } from '@mui/material';

import { formatWhen } from '@/lib/trades/display';
import { authorDisplayName, formatUsdFromCents, type TradeView } from '@/lib/trades/model';

export function MilestoneRail({
  view,
  onSign,
}: {
  view: TradeView;
  onSign: (milestoneId: string) => void;
}) {
  const complete = view.milestones.filter(
    (milestone) => milestone.importerSignedAt && milestone.exporterSignedAt,
  ).length;

  return (
    <Box
      component="section"
      sx={{
        p: 1.5,
        borderRadius: '8px',
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
      }}
    >
      <Stack direction="row" alignItems="baseline" justifyContent="space-between" sx={{ mb: 0.5 }}>
        <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600 }}>Milestones</Typography>
        <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>
          {complete} of {view.milestones.length} complete
        </Typography>
      </Stack>
      {view.milestones.map((milestone, index) => {
        const yours = view.viewingAs === 'importer' ? milestone.importerSignedAt : milestone.exporterSignedAt;
        const importerName = authorDisplayName(view, view.viewingAs, 'importer');
        const exporterName = authorDisplayName(view, view.viewingAs, 'exporter');
        return (
          <Box
            key={milestone.id}
            sx={{
              py: 1,
              borderTop: index === 0 ? 'none' : '1px solid',
              borderColor: 'divider',
            }}
          >
            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
              <Typography sx={{ fontSize: '0.8125rem', fontWeight: 500, minWidth: 0 }}>{milestone.title}</Typography>
              <Typography
                sx={{
                  fontSize: '0.75rem',
                  color: 'text.secondary',
                  flexShrink: 0,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                USD {formatUsdFromCents(milestone.amountCents)}
              </Typography>
              {yours ? (
                <Typography sx={{ fontSize: '0.75rem', color: 'success.main', flexShrink: 0 }}>Signed</Typography>
              ) : (
                <Button size="small" variant="text" onClick={() => onSign(milestone.id)} sx={{ minHeight: 28, px: 1 }}>
                  Sign
                </Button>
              )}
            </Stack>
            <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>
              {importerName} {milestone.importerSignedAt ? formatWhen(milestone.importerSignedAt) : 'waiting'}
              {' · '}
              {exporterName} {milestone.exporterSignedAt ? formatWhen(milestone.exporterSignedAt) : 'waiting'}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}
