'use client';

import { Box } from '@mui/material';

import { PlatformAuthForm } from '@/components/platform/PlatformAuthForm';

export default function PlatformAuthPage() {
  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        px: 2,
        background: (theme) =>
          `radial-gradient(1200px 600px at 20% -10%, ${theme.palette.primary.main}14, transparent),
           linear-gradient(180deg, ${theme.palette.background.default} 0%, ${theme.palette.background.paper} 100%)`,
      }}
    >
      <PlatformAuthForm />
    </Box>
  );
}
