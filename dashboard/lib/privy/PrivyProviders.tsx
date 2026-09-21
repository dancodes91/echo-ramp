'use client';

import { PrivyProvider } from '@privy-io/react-auth';
import type { ReactNode } from 'react';
import { base, baseSepolia, mainnet, polygon, sepolia } from 'viem/chains';

import { echoChain } from './chains';
import { getPrivyAppId, isPrivyConfigured } from './env';

export function EchoPrivyProviders({ children }: { children: ReactNode }) {
  if (!isPrivyConfigured()) {
    return children;
  }

  const appId = getPrivyAppId();
  if (!appId) {
    return children;
  }

  return (
    <PrivyProvider
      appId={appId}
      config={{
        appearance: {
          theme: 'dark',
          accentColor: '#5D57E0',
          walletChainType: 'ethereum-only',
        },
        defaultChain: echoChain(),
        supportedChains: [base, polygon, mainnet, sepolia, baseSepolia],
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
