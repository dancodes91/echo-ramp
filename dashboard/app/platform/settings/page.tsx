'use client';

import {
  Alert,
  Button,
  Card,
  CardContent,
  Stack,
  Typography,
} from '@mui/material';
import Link from 'next/link';

import { PageHeader } from '@/components/native/PageHeader';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { isPrivyConfigured } from '@/lib/privy';
import { useThemeMode } from '@/theme/ThemeContext';

export default function SettingsPage() {
  const { session, activeAccount } = usePlatform();
  const { mode, toggleTheme } = useThemeMode();

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Settings"
        subtitle="Appearance and security ownership. Rheza does not invent MFA or device lists the API does not expose."
      />

      <Card>
        <CardContent>
          <Stack spacing={1.5}>
            <Typography variant="h6">Appearance</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              Current theme · {mode}
            </Typography>
            <Button variant="outlined" onClick={toggleTheme} sx={{ alignSelf: 'flex-start' }}>
              Switch to {mode === 'dark' ? 'light' : 'dark'} mode
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack spacing={1.5}>
            <Typography variant="h6">Rheza session</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              Rheza stores a session id after login. There is no session-device inventory API, so
              this screen does not pretend to list phones or browsers.
            </Typography>
            <Typography sx={{ fontFamily: 'ui-monospace, monospace', wordBreak: 'break-all' }}>
              {session?.session_id ?? '—'}
            </Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              Active account · {activeAccount?.display_name ?? '—'} ({activeAccount?.account_id ?? '—'})
            </Typography>
            <Button component={Link} href="/platform/access" size="small">
              Switch account
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack spacing={1.5}>
            <Typography variant="h6">Authentication (MFA)</Typography>
            {isPrivyConfigured() ? (
              <Alert severity="info">
                Privy owns login for this deployment (email OTP, passkey, or Google). Rheza verifies
                the Privy access token server-side and never stores TOTP secrets or recovery
                phrases.
              </Alert>
            ) : (
              <NotConfiguredState
                title="Privy login is not configured"
                description="Set NEXT_PUBLIC_PRIVY_APP_ID for production login. Local demos may still use a development session. Rheza does not offer a parallel password or authenticator-app MFA."
              />
            )}
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack spacing={1.5}>
            <Typography variant="h6">Devices and passkeys</Typography>
            <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
              Wallet device shares and recovery live with Privy (or Palisade for the XRPL demo).
              Rheza does not enumerate devices and does not store private keys.
            </Typography>
            <Button component={Link} href="/platform/crypto" variant="outlined" sx={{ alignSelf: 'flex-start' }}>
              Open wallet
            </Button>
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
