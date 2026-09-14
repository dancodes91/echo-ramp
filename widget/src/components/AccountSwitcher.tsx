import type { AccountSummary } from '../types.js';
import { shouldShowAccountSwitcher } from '../lib/account-switcher.js';
import { Select } from './ui.js';

interface AccountSwitcherProps {
  accounts: AccountSummary[];
  activeAccountId: string | null;
  disabled?: boolean;
  onSwitch: (accountId: string) => void;
}

export function AccountSwitcher({
  accounts,
  activeAccountId,
  disabled,
  onSwitch,
}: AccountSwitcherProps) {
  if (!shouldShowAccountSwitcher(accounts)) {
    return null;
  }

  return (
    <label className="echo-account-switcher">
      <span className="echo-account-switcher__label">Account</span>
      <Select
        value={activeAccountId ?? accounts[0]?.account_id ?? ''}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          if (next && next !== activeAccountId) {
            onSwitch(next);
          }
        }}
      >
        {accounts.map((account) => (
          <option key={account.account_id} value={account.account_id}>
            {account.display_name} ({account.type})
          </option>
        ))}
      </Select>
    </label>
  );
}
