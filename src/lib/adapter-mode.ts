import { config } from '../config/index.js';
import {
  assertProviderConfigured,
  hasCredentials,
  isProviderEnabled,
} from '../adapters/registry.js';
import type { ProviderId } from '../adapters/contracts/common.js';

export type AdapterMode = 'stub' | 'sandbox' | 'live';

/** Whether adapters should call partner HTTP APIs (vs in-process stubs). */
export function getAdapterMode(): AdapterMode {
  return config.ADAPTER_MODE;
}

export function isStubMode(): boolean {
  return config.ADAPTER_MODE === 'stub';
}

/** A named account can be opened in the stub demo, or when BCB itself is live. */
export function canProvisionNamedAccount(): boolean {
  return isStubMode() || useBcbLiveHttp();
}

/**
 * Sandbox and live must behave like production: no HMAC/webhook skips, no
 * silent stub fallback, and required secrets present at boot.
 */
export function isHardenedAdapterMode(): boolean {
  return config.ADAPTER_MODE === 'sandbox' || config.ADAPTER_MODE === 'live';
}

/** Development bypasses are allowed only in stub mode outside production. */
export function allowsDevBypass(): boolean {
  return isStubMode() && config.NODE_ENV !== 'production';
}

/**
 * Whether to call a provider's real API.
 *
 * Three outcomes, and the third is the point: in stub mode we use in-process
 * fakes; with credentials we call the provider; and a provider that is
 * *enabled* but has no credentials throws rather than quietly falling back to
 * a stub, because silently serving a fake money path is worse than not booting
 * (rule 6). A provider nobody enabled is simply off.
 */
export function useProviderLiveHttp(provider: ProviderId): boolean {
  if (isStubMode()) {
    return false;
  }
  if (hasCredentials(provider)) {
    return true;
  }
  if (isProviderEnabled(provider)) {
    assertProviderConfigured(provider);
  }
  return false;
}

export function useLydiamLiveHttp(): boolean {
  return useProviderLiveHttp('lydiam');
}

export function useBcbLiveHttp(): boolean {
  if (config.NODE_ENV === 'test') {
    return false;
  }
  return useProviderLiveHttp('bcb');
}

export function usePlaidLiveHttp(): boolean {
  return useProviderLiveHttp('plaid_us');
}

export function useSumsubLiveHttp(): boolean {
  return useProviderLiveHttp('sumsub');
}

export function usePrivyLiveHttp(): boolean {
  return useProviderLiveHttp('privy');
}

export function useHoneycoinLiveHttp(): boolean {
  return useProviderLiveHttp('honeycoin');
}

export function useAveniaLiveHttp(): boolean {
  return useProviderLiveHttp('avenia');
}

export function useOnmetaLiveHttp(): boolean {
  return useProviderLiveHttp('onmeta');
}

export function useN3xtLiveHttp(): boolean {
  return useProviderLiveHttp('n3xt');
}

export function useXrplLiveMonitor(): boolean {
  if (isStubMode()) {
    return false;
  }
  return Boolean(config.XRPL_RPC_URL);
}
