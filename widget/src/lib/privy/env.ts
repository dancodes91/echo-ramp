export function getPrivyAppId(): string | undefined {
  const value = import.meta.env.VITE_PRIVY_APP_ID?.trim();
  return value || undefined;
}

export function isPrivyConfigured(): boolean {
  return Boolean(getPrivyAppId());
}

export function getPrivyChainId(): number {
  const raw = import.meta.env.VITE_PRIVY_CHAIN_ID?.trim();
  if (raw === '1') {
    return 1;
  }
  if (raw === '11155111') {
    return 11155111;
  }
  return 8453;
}
