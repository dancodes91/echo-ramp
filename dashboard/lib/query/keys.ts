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
  wallets: (accountId: string | null) => ['platform', 'wallets', accountId] as const,
  bankLinks: (accountId: string | null) => ['platform', 'bank-links', accountId] as const,
  railOrders: (accountId: string | null) => ['platform', 'rail-orders', accountId] as const,
  accountVerification: (accountId: string | null) =>
    ['platform', 'verification', 'privy', accountId] as const,
  sumsubKyc: ['platform', 'verification', 'sumsub'] as const,
  aveniaKyc: (accountId: string | null) =>
    ['platform', 'verification', 'avenia', accountId] as const,
  onmetaKyc: (accountId: string | null) =>
    ['platform', 'verification', 'onmeta', accountId] as const,
  settlement: (accountId: string | null) => ['platform', 'settlement', accountId] as const,
  kybPack: (accountId: string | null) => ['platform', 'verification', 'kyb-pack', accountId] as const,
  businessWallets: (accountId: string | null) => ['platform', 'business-wallets', accountId] as const,
  businessPayments: (accountId: string | null) => ['platform', 'business-payments', accountId] as const,
  businessCounterparties: (accountId: string | null) => ['platform', 'counterparties', accountId] as const,
  escrows: (accountId: string | null) => ['platform', 'escrows', accountId] as const,
};
