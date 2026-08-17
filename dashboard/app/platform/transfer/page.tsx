'use client';

import { useEffect, useState } from 'react';

import { PlatformTopbar } from '@/components/platform/PlatformTopbar';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { Card } from '@/components/ui/Card';
import {
  initiatePlatformTransfer,
  listPlatformWallets,
  type PlatformWallet,
} from '@/lib/platformApi';

export default function PlatformTransferPage() {
  const { token, accounts, activeAccount } = usePlatform();
  const [sourceAccountId, setSourceAccountId] = useState(activeAccount?.account_id ?? '');
  const [destAccountId, setDestAccountId] = useState('');
  const [sourceWallets, setSourceWallets] = useState<PlatformWallet[]>([]);
  const [destWallets, setDestWallets] = useState<PlatformWallet[]>([]);
  const [sourceWalletId, setSourceWalletId] = useState('');
  const [destWalletId, setDestWalletId] = useState('');
  const [amount, setAmount] = useState('100.00');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (activeAccount && !sourceAccountId) {
      setSourceAccountId(activeAccount.account_id);
    }
    if (accounts.length > 1 && !destAccountId) {
      const other = accounts.find((account) => account.account_id !== activeAccount?.account_id);
      setDestAccountId(other?.account_id ?? '');
    }
  }, [accounts, activeAccount, destAccountId, sourceAccountId]);

  useEffect(() => {
    if (!token || !sourceAccountId) {
      return;
    }
    void listPlatformWallets(token, sourceAccountId).then((result) => {
      setSourceWallets(result.wallets);
      setSourceWalletId(result.wallets[0]?.id ?? '');
    });
  }, [token, sourceAccountId]);

  useEffect(() => {
    if (!token || !destAccountId) {
      return;
    }
    void listPlatformWallets(token, destAccountId).then((result) => {
      setDestWallets(result.wallets);
      setDestWalletId(result.wallets[0]?.id ?? '');
    });
  }, [token, destAccountId]);

  const submit = async () => {
    if (!token) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const transfer = await initiatePlatformTransfer(token, {
        source_wallet_id: sourceWalletId,
        destination_wallet_id: destWalletId,
        amount,
      });
      setMessage(`Transfer ${transfer.transfer_id} ${transfer.status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="main">
      <PlatformTopbar
        title="Intergroup transfer"
        subtitle="Move RLUSD between two accounts this person can access. Source requires owner or admin."
      />
      {error && <p className="card__hint">{error}</p>}
      {message && <p className="card__hint">{message}</p>}
      <Card title="Transfer">
        <div className="session-form">
          <div className="field">
            <label>
              Source account
              <select value={sourceAccountId} onChange={(e) => setSourceAccountId(e.target.value)}>
                {accounts.map((account) => (
                  <option key={account.account_id} value={account.account_id}>
                    {account.display_name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="field">
            <label>
              Source wallet
              <select value={sourceWalletId} onChange={(e) => setSourceWalletId(e.target.value)}>
                {sourceWallets.map((wallet) => (
                  <option key={wallet.id} value={wallet.id}>
                    {wallet.address}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="field">
            <label>
              Destination account
              <select value={destAccountId} onChange={(e) => setDestAccountId(e.target.value)}>
                {accounts.map((account) => (
                  <option key={account.account_id} value={account.account_id}>
                    {account.display_name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="field">
            <label>
              Destination wallet
              <select value={destWalletId} onChange={(e) => setDestWalletId(e.target.value)}>
                {destWallets.map((wallet) => (
                  <option key={wallet.id} value={wallet.id}>
                    {wallet.address}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="field">
            <label>
              Amount
              <input value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
          </div>
          <button className="btn btn--primary" type="button" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Starting…' : 'Start transfer'}
          </button>
        </div>
      </Card>
    </main>
  );
}
