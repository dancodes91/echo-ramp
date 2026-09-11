'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { usePlatform } from '@/components/platform/PlatformProvider';
import {
  getAveniaKyc,
  getKycStatus,
  getOnmetaKyc,
  getPlatformAccountVerification,
  getPlatformKybPack,
  getPlatformSettlement,
  getUnifiedRailOrder,
  listPlatformActivity,
  listPlatformBalances,
  listPlatformBankLinks,
  listPlatformConnections,
  listPlatformEarnPositions,
  listPlatformEarnVaults,
  listPlatformRailOrders,
  listPlatformRails,
  listPlatformWallets,
  openPlatformConnection,
  type PlatformActivityItem,
} from '@/lib/platformApi';

import { livePollInterval } from './inFlight';
import { queryKeys } from './keys';

export function usePlatformActivity() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.activity(accountId),
    queryFn: () => listPlatformActivity(token!),
    enabled: Boolean(token),
    refetchInterval: (query) =>
      livePollInterval((query.state.data?.items ?? []).map((item) => item.status)),
  });
}

export function usePlatformConnections() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.connections(accountId),
    queryFn: () => listPlatformConnections(token!, accountId!),
    enabled: Boolean(token && accountId),
  });
}

export function useOpenConnection() {
  const { token, activeAccount } = usePlatform();
  const queryClient = useQueryClient();
  const accountId = activeAccount?.account_id ?? null;
  return useMutation({
    mutationFn: (input: { provider: string; capability: string; email?: string }) =>
      openPlatformConnection(token!, accountId!, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.connections(accountId) });
      await queryClient.invalidateQueries({ queryKey: ['platform', 'rails', accountId] });
    },
  });
}

export function usePlatformRails(input: {
  direction: 'onramp' | 'offramp';
  amount?: string;
  fiat_currency?: string;
  enabled?: boolean;
}) {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.rails(accountId, input.direction, input.amount, input.fiat_currency),
    queryFn: () =>
      listPlatformRails(token!, accountId!, {
        direction: input.direction,
        amount: input.amount,
        fiat_currency: input.fiat_currency,
      }),
    enabled: Boolean(token && accountId) && input.enabled !== false,
  });
}

export function usePlatformBalances() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.balances(accountId),
    queryFn: () => listPlatformBalances(token!, accountId!),
    enabled: Boolean(token && accountId),
  });
}

export function useEarnVaults() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.earnVaults(accountId),
    queryFn: () => listPlatformEarnVaults(token!, accountId!),
    enabled: Boolean(token && accountId),
  });
}

export function useEarnPositions() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.earnPositions(accountId),
    queryFn: () => listPlatformEarnPositions(token!, accountId!),
    enabled: Boolean(token && accountId),
    refetchInterval: (query) =>
      livePollInterval((query.state.data?.positions ?? []).map((row) => row.status)),
  });
}

export function useRailOrder(orderId: string | null) {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.railOrder(accountId, orderId),
    queryFn: () => getUnifiedRailOrder(token!, accountId!, orderId!),
    enabled: Boolean(token && accountId && orderId),
    refetchInterval: (query) => livePollInterval(query.state.data ? [query.state.data.status] : []),
  });
}

export function usePlatformWallets(accountId?: string | null) {
  const { token, activeAccount } = usePlatform();
  const resolved = accountId === undefined ? (activeAccount?.account_id ?? null) : accountId;
  return useQuery({
    queryKey: queryKeys.wallets(resolved),
    queryFn: () => listPlatformWallets(token!, resolved!),
    enabled: Boolean(token && resolved),
  });
}

export function usePlatformBankLinks() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.bankLinks(accountId),
    queryFn: () => listPlatformBankLinks(token!, accountId!),
    enabled: Boolean(token && accountId),
  });
}

export function usePlatformRailOrders() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.railOrders(accountId),
    queryFn: () => listPlatformRailOrders(token!, accountId!),
    enabled: Boolean(token && accountId),
    refetchInterval: (query) =>
      livePollInterval((query.state.data?.orders ?? []).map((row) => row.status)),
  });
}

export function useAccountVerification() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.accountVerification(accountId),
    queryFn: () => getPlatformAccountVerification(token!, accountId!),
    enabled: Boolean(token && accountId),
    refetchInterval: (query) => livePollInterval(query.state.data ? [query.state.data.status] : []),
  });
}

export function useSumsubKyc() {
  const { token } = usePlatform();
  return useQuery({
    queryKey: queryKeys.sumsubKyc,
    queryFn: () => getKycStatus(token!),
    enabled: Boolean(token),
  });
}

export function useAveniaKyc() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.aveniaKyc(accountId),
    queryFn: () => getAveniaKyc(token!, accountId!),
    enabled: Boolean(token && accountId),
    refetchInterval: (query) => livePollInterval(query.state.data ? [query.state.data.status] : []),
  });
}

export function useOnmetaKyc() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.onmetaKyc(accountId),
    queryFn: () => getOnmetaKyc(token!, accountId!),
    enabled: Boolean(token && accountId),
    refetchInterval: (query) => livePollInterval(query.state.data ? [query.state.data.status] : []),
  });
}

export function useSettlementDestination() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.settlement(accountId),
    queryFn: () => getPlatformSettlement(token!, accountId!),
    enabled: Boolean(token && accountId),
  });
}

export function useKybPack() {
  const { token, activeAccount } = usePlatform();
  const accountId = activeAccount?.account_id ?? null;
  return useQuery({
    queryKey: queryKeys.kybPack(accountId),
    queryFn: () => getPlatformKybPack(token!, accountId!),
    enabled: Boolean(token && accountId),
  });
}

export function activityItems(data: { items: PlatformActivityItem[] } | undefined) {
  return data?.items ?? [];
}
