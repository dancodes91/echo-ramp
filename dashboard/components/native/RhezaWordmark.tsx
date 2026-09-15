'use client';

import { Box, Typography } from '@mui/material';

export function RhezaWordmark({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <Box
        aria-label="Rheza"
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          width: 28,
          color: 'text.primary',
        }}
      >
        <Box sx={{ width: '100%', height: '1px', bgcolor: 'currentColor' }} />
        <Typography
          component="span"
          sx={{
            fontSize: '0.8rem',
            fontWeight: 400,
            letterSpacing: '0.08em',
            lineHeight: 1.45,
            py: '2px',
          }}
        >
          R
        </Typography>
        <Box sx={{ width: '100%', height: '1px', bgcolor: 'currentColor' }} />
      </Box>
    );
  }

  return (
    <Box
      aria-label="Rheza"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        width: '100%',
        color: 'text.primary',
      }}
    >
      <Box sx={{ height: '1px', bgcolor: 'currentColor' }} />
      <Typography
        component="span"
        sx={{
          fontSize: '1.35rem',
          fontWeight: 400,
          letterSpacing: '0.5em',
          lineHeight: 1.55,
          textAlign: 'center',
          pl: '0.5em',
        }}
      >
        RHEZA
      </Typography>
      <Box sx={{ height: '1px', bgcolor: 'currentColor' }} />
    </Box>
  );
}
