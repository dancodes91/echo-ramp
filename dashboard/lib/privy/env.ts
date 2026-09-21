export function getPrivyAppId(): string | undefined {
  const value = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  return value || undefined;
}

export function isPrivyConfigured(): boolean {
  return Boolean(getPrivyAppId());
}

/** Numeric EVM chain id used for embedded wallets. Default Base to match PRIMARY_CHAIN. */
export function getPrivyChainId(): number {
  const raw = process.env.NEXT_PUBLIC_PRIVY_CHAIN_ID?.trim();
  if (!raw) {
    return 8453;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 8453;
}

export function getEvmRpcUrl(): string | undefined {
  const value = process.env.NEXT_PUBLIC_EVM_RPC_URL?.trim();
  return value || undefined;
}

export function getPrivyFundingEnv(): 'sandbox' | 'production' {
  const raw = process.env.NEXT_PUBLIC_PRIVY_FUNDING_ENV?.trim().toLowerCase();
  if (raw === 'production') {
    return 'production';
  }
  return 'sandbox';
}

export function getPrivyBridgeProvider(): 'bridge' | 'bridge-sandbox' {
  return getPrivyFundingEnv() === 'production' ? 'bridge' : 'bridge-sandbox';
}

export function isPalisadeXrplEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_PALISADE_XRPL === 'true';
}
