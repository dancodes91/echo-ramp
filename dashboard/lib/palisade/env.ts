/** Map widget Vite env names onto Next public env for the native dashboard. */

export function palisadePublicEnv(name: string): string | undefined {
  const map: Record<string, string | undefined> = {
    VITE_PALISADE_CLIENT_ID: process.env.NEXT_PUBLIC_PALISADE_CLIENT_ID,
    VITE_PALISADE_ENVIRONMENT: process.env.NEXT_PUBLIC_PALISADE_ENVIRONMENT,
    VITE_PALISADE_ORIGIN: process.env.NEXT_PUBLIC_PALISADE_ORIGIN,
    VITE_PALISADE_LOGO_URL: process.env.NEXT_PUBLIC_PALISADE_LOGO_URL,
    VITE_PALISADE_ICON_URL: process.env.NEXT_PUBLIC_PALISADE_ICON_URL,
    VITE_PALISADE_LOGO_ALT: process.env.NEXT_PUBLIC_PALISADE_LOGO_ALT,
    VITE_PALISADE_PASSKEY_NAME: process.env.NEXT_PUBLIC_PALISADE_PASSKEY_NAME,
    VITE_PALISADE_CREATE_ENABLED: process.env.NEXT_PUBLIC_PALISADE_CREATE_ENABLED,
    VITE_PALISADE_CONNECT_ENABLED: process.env.NEXT_PUBLIC_PALISADE_CONNECT_ENABLED,
    VITE_PALISADE_AUTOCONNECT: process.env.NEXT_PUBLIC_PALISADE_AUTOCONNECT,
  };
  return map[name];
}

export function xrplPublicEnv(name: string): string | undefined {
  const map: Record<string, string | undefined> = {
    VITE_XRPL_NETWORK: process.env.NEXT_PUBLIC_XRPL_NETWORK,
    VITE_XRPL_WS_URL: process.env.NEXT_PUBLIC_XRPL_WS_URL,
    VITE_RLUSD_CURRENCY: process.env.NEXT_PUBLIC_RLUSD_CURRENCY,
    VITE_RLUSD_ISSUER: process.env.NEXT_PUBLIC_RLUSD_ISSUER,
    VITE_XRPL_FAUCET_ENABLED: process.env.NEXT_PUBLIC_XRPL_FAUCET_ENABLED,
    VITE_XRPL_FAUCET_URL: process.env.NEXT_PUBLIC_XRPL_FAUCET_URL,
  };
  return map[name];
}
