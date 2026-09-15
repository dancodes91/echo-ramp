import { PrivyProvider } from '@privy-io/react-auth';
import type { ReactNode } from 'react';
import { base, mainnet, polygon, sepolia } from 'viem/chains';

import { getPrivyAppId, getPrivyChainId, isPrivyConfigured } from './env.js';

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
        supportedChains: [base, polygon, mainnet, sepolia],
        embeddedWallets: {
          ethereum: {
            createOnLogin: 'off',
          },
        },
        loginMethods: ['email', 'google', 'passkey'],
      }}
    >
      {children}
    </PrivyProvider>
  );
}
