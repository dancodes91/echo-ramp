'use client';

import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';

import { RhezaWordmark } from '@/components/native/RhezaWordmark';

export function PlatformLogin({
  ready,
  configured,
  busy,
  error,
  onLogin,
}: {
  ready: boolean;
  configured: boolean;
  busy: boolean;
  error: string | null;
  onLogin: () => void;
}) {
  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'background.default',
        px: 2,
      }}
    >
      <Stack spacing={2.5} sx={{ width: '100%', maxWidth: 420 }}>
        <RhezaWordmark />
        <Typography color="text.secondary">
          Sign in with Privy to open your Rheza account. Sandbox uses the same login as production —
          there is no local stub session.
        </Typography>
        {!configured ? (
          <Alert severity="warning">
            Set <code>NEXT_PUBLIC_PRIVY_APP_ID</code> to the same Privy app as{' '}
            <code>VITE_PRIVY_APP_ID</code>, and allowlist <code>http://localhost:3001</code> plus the
            widget origin in the Privy Dashboard.
          </Alert>
        ) : null}
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Button
          variant="contained"
          size="large"
          onClick={onLogin}
          disabled={!configured || !ready || busy}
          sx={{ alignSelf: 'flex-start' }}
        >
          {busy || !ready ? <CircularProgress size={18} color="inherit" /> : 'Continue with Privy'}
        </Button>
      </Stack>
    </Box>
  );
}
