'use client';

import { Alert, Button, Stack, Typography } from '@mui/material';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Rheza UI crashed', error.message, info.componentStack);
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }
    return (
      <Stack spacing={2} sx={{ py: 6, px: 2, maxWidth: 480, mx: 'auto' }}>
        <Typography variant="h6">Something went wrong</Typography>
        <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
          The screen hit an unexpected error. Your funds are not affected — retry, or reload.
        </Typography>
        <Alert severity="error">{this.state.error.message}</Alert>
        <Button
          variant="contained"
          onClick={() => {
            this.setState({ error: null });
          }}
        >
          Try again
        </Button>
      </Stack>
    );
  }
}
