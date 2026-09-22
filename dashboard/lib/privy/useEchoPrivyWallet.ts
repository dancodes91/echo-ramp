'use client';

import { useCreateWallet, usePrivy, useSendTransaction, useSignTypedData, useWallets } from '@privy-io/react-auth';
import { useCallback, useMemo } from 'react';

import { echoChain } from './chains';
import { getPrivyChainId } from './env';

export function useEchoPrivyWallet() {
  const { ready, authenticated, user, login, logout, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { createWallet } = useCreateWallet();
  const { sendTransaction } = useSendTransaction();
  const { signTypedData } = useSignTypedData();

  const embedded = useMemo(() => {
    return (
      wallets.find((wallet) => wallet.walletClientType === 'privy' && wallet.address) ??
      wallets.find((wallet) => wallet.address?.startsWith('0x')) ??
      null
    );
  }, [wallets]);

  const address = embedded?.address ?? null;
  const chainId = getPrivyChainId();
  const chain = echoChain();

  const ensureWallet = useCallback(async () => {
    if (address) {
      return address;
    }
    const created = await createWallet();
    const createdAddress =
      created && typeof created === 'object' && 'address' in created
        ? String((created as { address?: string }).address ?? '')
        : '';
    return createdAddress || null;
  }, [address, createWallet]);

  return {
    ready,
    authenticated,
    user,
    login,
    logout,
    wallets,
    embedded,
    address,
    chainId,
    chain,
    sendTransaction,
    signTypedData,
    getAccessToken,
    ensureWallet,
    externalWalletId: embedded?.address ?? user?.id ?? null,
  };
}
