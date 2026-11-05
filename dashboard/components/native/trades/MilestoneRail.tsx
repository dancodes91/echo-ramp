'use client';

import { Box, Typography } from '@mui/material';

import { type PathwayStep, type StepTone, type TradePathway } from '@/lib/trades/pathway';
import { WINDOW } from '@/lib/trades/window';

const MARK: Record<StepTone, string> = {
  completed: '✓',
  refunded: '↩',
  ruled: '◆',
  disputed: '!',
  current: '',
  waiting: '',
  lapsed: '–',
};

function dotSx(tone: StepTone) {
  if (tone === 'completed') {
    return { background: WINDOW.green, color: WINDOW.canvas, border: 'none' };
  }
  if (tone === 'refunded') {
    return { background: 'transparent', color: WINDOW.muted, border: `1px solid ${WINDOW.line}` };
  }
  if (tone === 'disputed' || tone === 'current') {
    return { background: 'transparent', color: WINDOW.amber, border: `2px solid ${WINDOW.amber}` };
  }
  if (tone === 'ruled') {
    return { background: 'transparent', color: WINDOW.heldText, border: `1px solid ${WINDOW.heldText}` };
  }
  return { background: 'transparent', color: WINDOW.faint, border: `1px solid ${WINDOW.line}` };
}

export function MilestoneRail({
  pathway,
  selectedId,
  onSelect,
  negotiating,
  reviewWindowDays,
}: {
  pathway: TradePathway;
  selectedId: string;
  onSelect: (stepId: string) => void;
  negotiating: boolean;
  reviewWindowDays: number;
}) {
  const released = pathway.steps.filter(
    (step) => step.id !== 'terms' && step.id !== 'funds' && step.tone === 'completed',
  ).length;
  const milestoneCount = pathway.steps.filter((step) => step.id !== 'terms' && step.id !== 'funds').length;

  return (
    <Box component="section" aria-label="Milestones" sx={{ background: WINDOW.card, borderRadius: '8px', px: 3, pb: 2 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1.75, gap: 2 }}>
        <Typography sx={{ fontSize: '1rem', fontWeight: 500, color: WINDOW.text }}>Milestones</Typography>
        <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.faint, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
          {negotiating
            ? 'Proposed until both sides sign'
            : `${released} of ${milestoneCount} released · ${reviewWindowDays} day review window`}
        </Typography>
      </Box>
      {pathway.steps.map((step) => (
        <StepRow key={step.id} step={step} selected={step.id === selectedId} onSelect={onSelect} />
      ))}
    </Box>
  );
}

function StepRow({
  step,
  selected,
  onSelect,
}: {
  step: PathwayStep;
  selected: boolean;
  onSelect: (stepId: string) => void;
}) {
  return (
    <Box
      component="button"
      type="button"
      onClick={() => onSelect(step.id)}
      aria-current={step.tone === 'current' ? 'step' : undefined}
      sx={{
        width: '100%',
        display: 'flex',
        gap: 2,
        py: 1.75,
        px: selected ? 1 : 0,
        mx: selected ? -1 : 0,
        border: 0,
        borderTop: `1px solid ${WINDOW.line}`,
        borderRadius: selected ? '8px' : 0,
        background: selected ? 'rgba(143,163,232,0.08)' : 'transparent',
        color: WINDOW.muted,
        font: 'inherit',
        textAlign: 'left',
        cursor: 'pointer',
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: 28,
          height: 28,
          flex: 'none',
          borderRadius: '999px',
          display: 'grid',
          placeItems: 'center',
          fontSize: '0.75rem',
          fontWeight: 600,
          boxSizing: 'border-box',
          ...dotSx(step.tone),
        }}
      >
        {MARK[step.tone]}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography sx={{ color: WINDOW.text, fontWeight: 500 }}>{step.title}</Typography>
            <Typography
              component="span"
              sx={{
                fontSize: '0.75rem',
                fontWeight: 500,
                px: 1,
                py: 0.25,
                borderRadius: '999px',
                color: step.tone === 'completed' ? WINDOW.green : step.tone === 'current' || step.tone === 'disputed' ? WINDOW.amber : WINDOW.faint,
                border: '1px solid',
                borderColor: step.tone === 'completed' ? 'rgba(79,216,140,0.45)' : step.tone === 'current' || step.tone === 'disputed' ? 'rgba(229,178,89,0.45)' : WINDOW.line,
              }}
            >
              {step.label}
            </Typography>
          </Box>
          {step.amountLabel ? (
            <Typography sx={{ color: WINDOW.text, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
              {step.amountLabel}
            </Typography>
          ) : null}
        </Box>
        <Typography sx={{ fontSize: '0.8125rem', color: WINDOW.muted }}>{step.detail}</Typography>
      </Box>
    </Box>
  );
}
