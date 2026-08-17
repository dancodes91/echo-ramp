'use client';

import { Topbar } from '@/components/Topbar';
import { usePlatform } from './PlatformProvider';

export function PlatformTopbar({ title, subtitle }: { title: string; subtitle: string }) {
  const { accounts, activeAccount, switchAccount, loading } = usePlatform();

  return (
    <div className="platform-topbar">
      <Topbar title={title} subtitle={subtitle} pill="platform · dev session" />
      {accounts.length > 1 && (
        <label className="platform-switcher">
          <span>Account</span>
          <select
            value={activeAccount?.account_id ?? ''}
            disabled={loading}
            onChange={(event) => void switchAccount(event.target.value)}
          >
            {accounts.map((account) => (
              <option key={account.account_id} value={account.account_id}>
                {account.display_name} ({account.role})
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
