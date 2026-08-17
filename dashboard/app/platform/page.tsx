'use client';

import Link from 'next/link';

import { PlatformTopbar } from '@/components/platform/PlatformTopbar';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { Card } from '@/components/ui/Card';

export default function PlatformHomePage() {
  const { accounts, activeAccount, loading, error } = usePlatform();

  return (
    <main className="main">
      <PlatformTopbar
        title="Platform"
        subtitle="Switch between personal and corporate accounts you can access. Auth is the local dev session until a person-level login is chosen."
      />
      {error && <p className="card__hint">{error}</p>}
      {loading && <p className="card__hint">Loading accounts…</p>}
      <div className="stat-grid">
        <Card title="Active account">
          <p>{activeAccount?.display_name ?? '—'}</p>
          <p className="card__hint">
            {activeAccount ? `${activeAccount.type} · ${activeAccount.role}` : 'No account loaded'}
          </p>
        </Card>
        <Card title="Accessible accounts">
          <p>{accounts.length}</p>
          <p className="card__hint">Personal plus any corporate accounts granted to this person.</p>
        </Card>
      </div>
      <Card title="Where to go">
        <p>
          <Link href="/platform/wallets">Wallets</Link> ·{' '}
          <Link href="/platform/banks">Bank links</Link> ·{' '}
          <Link href="/platform/transfer">Intergroup transfer</Link>
        </p>
      </Card>
    </main>
  );
}
