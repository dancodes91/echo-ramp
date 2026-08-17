'use client';

import { useEffect, useState } from 'react';

import { PlatformTopbar } from '@/components/platform/PlatformTopbar';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { Card } from '@/components/ui/Card';
import { Table } from '@/components/ui/Table';
import { listPlatformWallets, registerPlatformWallet, type PlatformWallet } from '@/lib/platformApi';

export default function PlatformWalletsPage() {
  const { token, activeAccount } = usePlatform();
  const [wallets, setWallets] = useState<PlatformWallet[]>([]);
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || !activeAccount) {
      return;
    }
    void listPlatformWallets(token, activeAccount.account_id)
      .then((result) => setWallets(result.wallets))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load wallets'));
  }, [token, activeAccount]);

  const register = async () => {
    if (!token) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await registerPlatformWallet(token, address.trim());
      setAddress('');
      if (activeAccount) {
        const result = await listPlatformWallets(token, activeAccount.account_id);
        setWallets(result.wallets);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register wallet');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="main">
      <PlatformTopbar
        title="Wallets"
        subtitle={`XRPL wallets for ${activeAccount?.display_name ?? 'the active account'}.`}
      />
      {error && <p className="card__hint">{error}</p>}
      <Card title="Register wallet">
        <div className="field field--inline">
          <label>
            Address
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="r..." />
          </label>
          <button className="btn btn--primary" type="button" disabled={busy} onClick={() => void register()}>
            {busy ? 'Saving…' : 'Register'}
          </button>
        </div>
      </Card>
      <Card title="Account wallets">
        <Table
          headers={['Address', 'Chain', 'Asset']}
          rows={wallets.map((wallet) => [wallet.address, wallet.chain, wallet.asset])}
        />
      </Card>
    </main>
  );
}
