import type { AccountSummary, ClientSession } from '../types.js';

export function shouldShowAccountSwitcher(accounts: AccountSummary[]): boolean {
  return accounts.length > 1;
}

export function activeAccountFromSession(
  session: Pick<ClientSession, 'account' | 'account_id'> | null | undefined,
  accounts: AccountSummary[],
): AccountSummary | null {
  const activeId = session?.account?.id ?? session?.account_id;
  if (activeId) {
    return accounts.find((account) => account.account_id === activeId) ?? null;
  }
  return accounts.find((account) => account.active) ?? accounts[0] ?? null;
}

export function activeAccountLabel(
  session: Pick<ClientSession, 'account' | 'account_id'> | null | undefined,
  accounts: AccountSummary[],
): string | null {
  if (session?.account?.display_name) {
    return session.account.display_name;
  }
  return activeAccountFromSession(session, accounts)?.display_name ?? null;
}
