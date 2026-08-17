'use client';

import { useEffect, useState } from 'react';

import { PlatformTopbar } from '@/components/platform/PlatformTopbar';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { Card } from '@/components/ui/Card';
import { Table } from '@/components/ui/Table';
import { listPlatformBankLinks, type PlatformBankLink } from '@/lib/platformApi';

export default function PlatformBanksPage() {
  const { token, activeAccount } = usePlatform();
  const [links, setLinks] = useState<PlatformBankLink[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !activeAccount) {
      return;
    }
    void listPlatformBankLinks(token, activeAccount.account_id)
      .then((result) => setLinks(result.bank_links))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load bank links'));
  }, [token, activeAccount]);

  return (
    <main className="main">
      <PlatformTopbar
        title="Bank links"
        subtitle={`Linked banks for ${activeAccount?.display_name ?? 'the active account'}.`}
      />
      {error && <p className="card__hint">{error}</p>}
      <Card title="Linked accounts" hint="Bank links are scoped to the selected account, not the person.">
        <Table
          headers={['Institution', 'Masked', 'Provider', 'Status']}
          rows={links.map((link) => [
            link.institution_name ?? '—',
            link.masked_account_number ?? '—',
            link.provider,
            link.status,
          ])}
        />
      </Card>
    </main>
  );
}
