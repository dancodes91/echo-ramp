'use client';

import { Alert, Button } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { usePlaidLink } from 'react-plaid-link';

import { completeBankLink, initiateBankLink } from '@/lib/platformApi';
import { isStubPlaidToken, stubPublicToken } from '@/lib/plaid';

const BANK_LINKS_QUERY_PREFIX = ['platform', 'bank-links'] as const;

export function ConnectBankButton({
  token,
  onLinked,
  disabled,
}: {
  token: string;
  onLinked: () => void;
  disabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLinked = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: BANK_LINKS_QUERY_PREFIX });
    onLinked();
  }, [onLinked, queryClient]);

  const onSuccess = useCallback(
    async (publicToken: string | null, metadata: { accounts: Array<{ id: string }> }) => {
      if (!linkId || !publicToken) {
        return;
      }
      try {
        await completeBankLink(token, linkId, publicToken, metadata.accounts[0]?.id);
        handleLinked();
        setLinkToken(null);
        setLinkId(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to complete bank link');
      }
    },
    [handleLinked, linkId, token],
  );

  const { open, ready } = usePlaidLink({
    token: linkToken,
    onSuccess,
  });

  useEffect(() => {
    if (linkToken && ready && !isStubPlaidToken(linkToken)) {
      open();
    }
  }, [linkToken, open, ready]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await initiateBankLink(token);
      if (isStubPlaidToken(result.link_token)) {
        await completeBankLink(token, result.link_id, stubPublicToken(result.link_id));
        handleLinked();
        return;
      }
      setLinkToken(result.link_token);
      setLinkId(result.link_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start bank link');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="contained" onClick={() => void start()} disabled={disabled || busy}>
        {busy ? 'Preparing…' : 'Connect bank'}
      </Button>
      {error ? (
        <Alert severity="error" sx={{ mt: 1 }}>
          {error}
        </Alert>
      ) : null}
    </>
  );
}
