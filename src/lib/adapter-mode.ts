import { config } from '../config/index.js';

export type AdapterMode = 'stub' | 'sandbox' | 'live';

/** Whether adapters should call partner HTTP APIs (vs in-process stubs). */
export function getAdapterMode(): AdapterMode {
  return config.ADAPTER_MODE;
}

export function isStubMode(): boolean {
  return config.ADAPTER_MODE === 'stub';
}

export function useLydiamLiveHttp(): boolean {
  if (isStubMode()) {
    return false;
  }
  return Boolean(config.LYDIAM_API_BASE_URL && config.LYDIAM_API_KEY);
}

export function useBcbLiveHttp(): boolean {
  if (isStubMode()) {
    return false;
  }
  if (config.NODE_ENV === 'test') {
    return false;
  }
  return Boolean(
    config.BCB_CLIENT_ID && config.BCB_CLIENT_SECRET && config.BCB_ACCOUNT_ID,
  );
}

export function usePlaidLiveHttp(): boolean {
  if (isStubMode()) {
    return false;
  }
  return Boolean(config.PLAID_CLIENT_ID && config.PLAID_SECRET);
}

export function useSumsubLiveHttp(): boolean {
  if (isStubMode()) {
    return false;
  }
  return Boolean(config.SUMSUB_APP_TOKEN && config.SUMSUB_SECRET_KEY);
}

export function useXrplLiveMonitor(): boolean {
  if (isStubMode()) {
    return false;
  }
  return Boolean(config.XRPL_RPC_URL);
}
