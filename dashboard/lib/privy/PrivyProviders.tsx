'use client';

import { PrivyProvider } from '@privy-io/react-auth';
import type { ReactNode } from 'react';
import { base, mainnet, sepolia } from 'viem/chains';

import { getPrivyAppId, getPrivyChainId, isPrivyConfigured } from './env';

function defaultChain() {
  const id = getPrivyChainId();
  if (id === 1) {
    return mainnet;
  }
  if (id === 11155111) {
    return sepolia;
  }
  return base;
}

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
        defaultChain: defaultChain(),
        supportedChains: [base, mainnet, sepolia],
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
