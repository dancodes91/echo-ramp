export function getPrivyAppId(): string | undefined {
  const value = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  return value || undefined;
}

export function isPrivyConfigured(): boolean {
  return Boolean(getPrivyAppId());
}

export function getPrivyChainId(): number {
  const raw = process.env.NEXT_PUBLIC_PRIVY_CHAIN_ID?.trim();
  if (raw === '1') {
    return 1;
  }
  return 11155111;
}

export function getEvmRpcUrl(): string | undefined {
  const value = process.env.NEXT_PUBLIC_EVM_RPC_URL?.trim();
  return value || undefined;
}

export function isPalisadeXrplEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_PALISADE_XRPL === 'true';
}
