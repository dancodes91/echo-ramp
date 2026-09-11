export const queryKeys = {
  session: ['platform', 'session'] as const,
  accounts: ['platform', 'accounts'] as const,
  activity: (accountId: string | null) => ['platform', 'activity', accountId] as const,
  connections: (accountId: string | null) => ['platform', 'connections', accountId] as const,
  rails: (
    accountId: string | null,
    direction: string,
    amount?: string,
    fiat?: string,
  ) => ['platform', 'rails', accountId, direction, amount ?? '', fiat ?? ''] as const,
  balances: (accountId: string | null) => ['platform', 'balances', accountId] as const,
  earnVaults: (accountId: string | null) => ['platform', 'earn', 'vaults', accountId] as const,
  earnPositions: (accountId: string | null) =>
    ['platform', 'earn', 'positions', accountId] as const,
  railOrder: (accountId: string | null, orderId: string | null) =>
    ['platform', 'rail-order', accountId, orderId] as const,
};
