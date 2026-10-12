import type {
  IdentityCaptureProvider,
  IdentityCaptureProviderId,
} from './contracts/identity-capture.provider.js';
import { getSumsubAdapter } from './sumsub.adapter.js';

export function getIdentityCaptureProvider(
  provider: IdentityCaptureProviderId = 'sumsub',
): IdentityCaptureProvider {
  switch (provider) {
    case 'sumsub':
      return getSumsubAdapter();
  }
}
