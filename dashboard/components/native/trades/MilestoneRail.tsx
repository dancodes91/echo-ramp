'use client';

import { Box, Typography } from '@mui/material';

import { type PathwayStep, type StepTone, type TradePathway } from '@/lib/trades/pathway';

const CIRCLE = 32;
const PAD_Y = 12;
const BAR = 3;
const BAR_TOP = PAD_Y + CIRCLE / 2 - BAR / 2;

const MARK: Record<StepTone, string> = {
  completed: '✓',
  refunded: '↩',
  ruled: '◆',
  disputed: '!',
  current: '',
  waiting: '',
  lapsed: '–',
};

const TONE_COLOR: Record<StepTone, string> = {
  completed: 'success.main',
  refunded: 'error.main',
  ruled: 'info.main',
  disputed: 'warning.main',
  current: 'primary.main',
  waiting: 'text.disabled',
  lapsed: 'text.secondary',
};

export function MilestoneRail({
  pathway,
  selectedId,
  onSelect,
}: {
  pathway: TradePathway;
  selectedId: string;
  onSelect: (stepId: string) => void;
}) {
  const steps = pathway.steps;
  const count = steps.length;
  const span = Math.max(count - 1, 1);
  const currentIndex = steps.findIndex((step) => step.id === pathway.currentId);
  let doneIndex = -1;
  for (let index = 0; index < count; index += 1) {
    if (steps[index]?.tone !== 'completed') {
      break;
    }
    doneIndex = index;
  }

  let greenEnd = 0;
  let accentStart = 0;
  let accentEnd = 0;
  if (count > 1 && doneIndex >= 0) {
    if (currentIndex === doneIndex + 1) {
      greenEnd = (doneIndex + 0.72) / span;
      accentStart = greenEnd;
      accentEnd = currentIndex / span;
    } else if (currentIndex >= 0 && currentIndex <= doneIndex) {
      greenEnd = currentIndex / span;
    } else {
      greenEnd = doneIndex / span;
    }
  }

  const inset = `${50 / Math.max(count, 1)}%`;

  return (
    <Box sx={{ overflowX: 'auto', px: 1, pt: 1, pb: 0.5 }}>
      <Box sx={{ position: 'relative', display: 'flex', minWidth: count * 112 }}>
        <Box
          sx={{
            position: 'absolute',
            top: BAR_TOP,
            left: inset,
            right: inset,
            height: BAR,
            borderRadius: 2,
            bgcolor: 'divider',
            overflow: 'hidden',
          }}
        >
          {greenEnd > 0 ? (
            <Box
              sx={{
                position: 'absolute',
                left: 0,
                top: 0,
                bottom: 0,
                width: `${greenEnd * 100}%`,
                bgcolor: 'success.main',
              }}
            />
          ) : null}
          {accentEnd > accentStart ? (
            <Box
              sx={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${accentStart * 100}%`,
                width: `${(accentEnd - accentStart) * 100}%`,
                bgcolor: 'primary.main',
              }}
            />
          ) : null}
        </Box>
        {steps.map((step, index) => (
          <StepButton
            key={step.id}
            step={step}
            index={index}
            selected={step.id === selectedId}
            current={step.id === pathway.currentId}
            onSelect={onSelect}
          />
        ))}
      </Box>
    </Box>
  );
}

function StepButton({
  step,
  index,
  selected,
  current,
  onSelect,
}: {
  step: PathwayStep;
  index: number;
  selected: boolean;
  current: boolean;
  onSelect: (stepId: string) => void;
}) {
  const filled = step.tone !== 'waiting';
  const mark = step.tone === 'waiting' ? String(index + 1) : MARK[step.tone];
  const showDot = step.tone === 'current';
  return (
    <Box
      component="button"
      type="button"
      onClick={() => onSelect(step.id)}
      aria-current={current ? 'step' : undefined}
      sx={{
        position: 'relative',
        zIndex: 1,
        flex: '1 0 112px',
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 0.75,
        px: 0.5,
        pt: `${PAD_Y}px`,
        pb: 1,
        border: 'none',
        bgcolor: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        font: 'inherit',
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: CIRCLE,
          height: CIRCLE,
          borderRadius: '50%',
          boxSizing: 'border-box',
          border: '2px solid',
          borderColor: filled ? TONE_COLOR[step.tone] : 'divider',
          bgcolor: filled ? TONE_COLOR[step.tone] : 'background.paper',
          color: filled ? 'common.white' : 'text.secondary',
          display: 'grid',
          placeItems: 'center',
          fontSize: '0.75rem',
          fontWeight: 700,
          lineHeight: 1,
          boxShadow: (theme) =>
            selected && !current ? `0 0 0 3px ${theme.palette.background.paper}, 0 0 0 5px ${theme.palette.primary.main}` : 'none',
        }}
      >
        {showDot ? <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'common.white' }} /> : mark}
      </Box>
      <Typography
        sx={{
          fontSize: '0.75rem',
          fontWeight: current || selected ? 700 : 500,
          lineHeight: 1.25,
          textAlign: 'center',
          color: current ? 'text.primary' : 'text.secondary',
        }}
      >
        {step.title}
      </Typography>
    </Box>
  );
}
