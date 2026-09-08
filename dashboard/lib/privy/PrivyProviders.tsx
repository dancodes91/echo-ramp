'use client';

import { PrivyProvider } from '@privy-io/react-auth';
import type { ReactNode } from 'react';
import { mainnet, sepolia } from 'viem/chains';

import { getPrivyAppId, getPrivyChainId, isPrivyConfigured } from './env';

export function EchoPrivyProviders({ children }: { children: ReactNode }) {
  if (!isPrivyConfigured()) {
    return children;
  }

  const appId = getPrivyAppId();
  if (!appId) {
    return children;
  }

  const defaultChain = getPrivyChainId() === 1 ? mainnet : sepolia;

  return (
    <PrivyProvider
      appId={appId}
      config={{
        appearance: {
          theme: 'dark',
          accentColor: '#7C5CFF',
          walletChainType: 'ethereum-only',
        },
        defaultChain,
        supportedChains: [sepolia, mainnet],
        embeddedWallets: {
          ethereum: {
            createOnLogin: 'users-without-wallets',
          },
        },
        loginMethods: ['email', 'google', 'passkey'],
      }}
    >
      {children}
    </PrivyProvider>
  );
}
