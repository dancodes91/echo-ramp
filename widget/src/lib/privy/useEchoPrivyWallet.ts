import { usePrivy, useSendTransaction, useSignTypedData, useWallets } from '@privy-io/react-auth';
import { useMemo } from 'react';

export function useEchoPrivyWallet() {
  const { ready, authenticated, user, login, logout, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { sendTransaction } = useSendTransaction();
  const { signTypedData } = useSignTypedData();

  const embedded = useMemo(() => {
    return (
      wallets.find((wallet) => wallet.walletClientType === 'privy' && wallet.address) ??
      wallets.find((wallet) => wallet.address?.startsWith('0x')) ??
      null
    );
  }, [wallets]);

  return {
    ready,
    authenticated,
    user,
    login,
    logout,
    wallets,
    embedded,
    address: embedded?.address ?? null,
    sendTransaction,
    signTypedData,
    getAccessToken,
  };
}
