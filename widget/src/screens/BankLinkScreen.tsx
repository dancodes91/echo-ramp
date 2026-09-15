import { useCallback, useState } from 'react';
import { usePlaidLink } from 'react-plaid-link';

import type { ApiClient } from '../api/client.js';
import { Alert, Button, Card } from '../components/ui.js';
import { ActiveAccountBanner } from '../components/ActiveAccount.js';
import { isStubPlaidToken, stubPublicToken } from '../lib/plaid.js';

interface BankLinkScreenProps {
  api: ApiClient;
  accountName?: string | null;
  onDone: () => void;
}

export function BankLinkScreen({ api, accountName, onDone }: BankLinkScreenProps) {
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const startLink = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.initiateBankLink();
      if (isStubPlaidToken(result.link_token)) {
        // Stub adapter: no real Plaid UI to open — complete the link directly.
        await api.completeBankLink(result.link_id, stubPublicToken(result.link_id));
        await onDone();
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

  const onSuccess = useCallback(
    async (publicToken: string, metadata: { accounts: Array<{ id: string }> }) => {
      if (!linkId) {
        return;
      }
      try {
        await api.completeBankLink(linkId, publicToken, metadata.accounts[0]?.id);
        await onDone();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to complete bank link');
      }
    },
    [api, linkId, onDone],
  );

  const { open, ready } = usePlaidLink({
    token: linkToken,
    onSuccess,
  });

  return (
    <Card title="Link your bank">
      <ActiveAccountBanner name={accountName ?? null} />
      <Alert variant="info">
        Connect the bank account you will use to send or receive fiat. You authorise each payment — Rheza does not
        pull funds without your approval.
      </Alert>
      {error && <Alert variant="error">{error}</Alert>}
      {!linkToken ? (
        <Button onClick={startLink} disabled={busy}>
          {busy ? 'Preparing…' : 'Connect bank'}
        </Button>
      ) : (
        <Button onClick={() => open()} disabled={!ready}>
          Open Plaid Link
        </Button>
      )}
    </Card>
  );
}
