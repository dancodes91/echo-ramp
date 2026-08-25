'use client';

import LoginIcon from '@mui/icons-material/Login';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { usePasswordless } from 'amazon-cognito-passwordless-auth/react';
import { signUp } from 'aws-amplify/auth';
import { useCallback, useEffect, useState } from 'react';

import { useCognitoBootstrap } from '@/components/platform/CognitoAuthBootstrap';

function getRandomString(bytes: number) {
  const randomValues = new Uint8Array(bytes);
  window.crypto.getRandomValues(randomValues);
  return `aA1@${Array.from(randomValues)
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')}`;
}

function hasAuthenticationLink(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const hasHashFragment = Boolean(window.location.hash && window.location.hash.length > 1);
  const url = new URL(window.location.href);
  return hasHashFragment || url.searchParams.has('code');
}

/** Stub note when Cognito env is not set — no passwordless hooks. */
function StubAuthNote() {
  return (
    <Stack spacing={2} sx={{ maxWidth: 420, mx: 'auto', py: 8 }}>
      <Typography variant="h4" sx={{ fontWeight: 700 }}>
        Echo
      </Typography>
      <Typography color="text.secondary">
        Cognito is not configured for this environment. The platform uses the local stub session so
        demos keep working.
      </Typography>
      <Button href="/platform" variant="contained" size="large">
        Continue to platform
      </Button>
    </Stack>
  );
}

/** Magic-link form — only mounted under PasswordlessContextProvider. */
function CognitoMagicLinkForm() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isProcessingLink, setIsProcessingLink] = useState(false);
  const [authLinkExpired, setAuthLinkExpired] = useState(false);
  const [selectedMode, setSelectedMode] = useState<'choice' | 'sign-in' | 'sign-up'>('choice');
  const { requestSignInLink, signInStatus } = usePasswordless();

  const handleExpiredLink = useCallback(() => {
    setIsProcessingLink(false);
    setAuthLinkExpired(true);
    setSelectedMode('sign-in');
    setError('Your login link has expired or is invalid. Enter your email to request a new one.');
    window.history.replaceState({}, document.title, window.location.pathname);
  }, []);

  useEffect(() => {
    if (hasAuthenticationLink()) {
      setIsProcessingLink(true);
      setAuthLinkExpired(false);
    }
  }, []);

  useEffect(() => {
    if (!isProcessingLink) {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      if (signInStatus === 'NOT_SIGNED_IN' || signInStatus === 'CHECKING') {
        handleExpiredLink();
      }
    }, 8000);
    return () => window.clearTimeout(timeoutId);
  }, [handleExpiredLink, isProcessingLink, signInStatus]);

  useEffect(() => {
    if (signInStatus !== 'NOT_SIGNED_IN' && signInStatus !== 'CHECKING') {
      setIsProcessingLink(false);
      setAuthLinkExpired(false);
    }
  }, [signInStatus]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (selectedMode === 'sign-up') {
        await signUp({
          username: email,
          password: getRandomString(30),
          options: { userAttributes: { email } },
        });
      }
      const { signInLinkRequested } = requestSignInLink({
        username: email,
        redirectUri: `${window.location.origin}/platform/auth`,
      });
      await signInLinkRequested;
      setLinkSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send sign-in link');
    } finally {
      setLoading(false);
    }
  };

  if (isProcessingLink && !authLinkExpired) {
    return (
      <Stack alignItems="center" spacing={2} sx={{ py: 10 }}>
        <CircularProgress />
        <Typography>Signing you in…</Typography>
      </Stack>
    );
  }

  if (linkSent) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 420, mx: 'auto', py: 8 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          Check your email
        </Typography>
        <Typography color="text.secondary">
          We sent a magic link to <strong>{email}</strong>. Open it on this device to finish signing
          in.
        </Typography>
        <Button variant="text" onClick={() => setLinkSent(false)}>
          Use a different email
        </Button>
      </Stack>
    );
  }

  if (selectedMode === 'choice') {
    return (
      <Stack spacing={2.5} sx={{ maxWidth: 420, mx: 'auto', py: 8 }}>
        <Typography variant="h4" sx={{ fontWeight: 700 }}>
          Echo
        </Typography>
        <Typography color="text.secondary">Sign in or create an account with your email.</Typography>
        <Button
          variant="contained"
          size="large"
          startIcon={<LoginIcon />}
          onClick={() => setSelectedMode('sign-in')}
        >
          Log in
        </Button>
        <Button
          variant="outlined"
          size="large"
          startIcon={<PersonAddIcon />}
          onClick={() => setSelectedMode('sign-up')}
        >
          Sign up
        </Button>
      </Stack>
    );
  }

  return (
    <Box component="form" onSubmit={handleSubmit} sx={{ maxWidth: 420, mx: 'auto', py: 8 }}>
      <Stack spacing={2.5}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          {selectedMode === 'sign-up' ? 'Create your account' : 'Log in'}
        </Typography>
        <Typography color="text.secondary">
          We’ll email you a magic link — no password needed.
        </Typography>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <TextField
          label="Email"
          type="email"
          required
          fullWidth
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button type="submit" variant="contained" size="large" disabled={loading || !email}>
          {loading ? <CircularProgress size={22} color="inherit" /> : 'Email me a link'}
        </Button>
        <Button variant="text" onClick={() => setSelectedMode('choice')}>
          Back
        </Button>
      </Stack>
    </Box>
  );
}

export function PlatformAuthForm() {
  const { config } = useCognitoBootstrap();
  if (!config?.configured) {
    return <StubAuthNote />;
  }
  return <CognitoMagicLinkForm />;
}
