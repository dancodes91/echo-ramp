import type {
  PlatformAccountCapabilities,
  PlatformCapabilityDecision,
} from './platformApi';

export type PortalAction =
  | 'setup.identity'
  | 'setup.kyb'
  | 'setup.wallet'
  | 'setup.fiat_provider'
  | 'wallet.transfer'
  | 'fiat.in'
  | 'fiat.out';

const DENIAL_COPY: Record<string, string> = {
  insufficient_role: 'An owner or administrator must do this.',
  account_not_active: 'This account is not active for this action.',
  account_closed: 'This account is closed.',
  account_suspended: 'This account is temporarily restricted.',
  account_suspension_status_required: 'Account restrictions are still being checked.',
  personal_verification_required: 'Complete your personal identity check first.',
  kyb_pack_submission_required: 'Submit the Rheza business pack first.',
  sanctions_clearance_required: 'Sanctions screening must clear before this action.',
  provider_connection_required: 'Open this payment provider connection first.',
  provider_connection_inactive: 'This payment provider connection is not active.',
  provider_verification_required: 'This provider still needs to approve the account.',
  provider_capability_missing: 'This provider has not enabled this payment direction.',
  organization_quorum_setup_required:
    'Business wallet setup needs two linked administrators. Team invitations are not available yet.',
};

export function capabilityDecision(
  capabilities: PlatformAccountCapabilities | null,
  action: PortalAction,
  provider?: string,
): PlatformCapabilityDecision {
  if ((action === 'fiat.in' || action === 'fiat.out') && provider) {
    const summary = capabilities?.providers.find((row) => row.provider === provider);
    return (
      (action === 'fiat.in' ? summary?.actions.fiat_in : summary?.actions.fiat_out) ?? {
        allowed: false,
        denial_codes: ['provider_connection_required'],
      }
    );
  }
  return (
    capabilities?.capabilities[action] ?? {
      allowed: false,
      denial_codes: ['account_not_active'],
    }
  );
}

export function denialMessages(decision: PlatformCapabilityDecision): string[] {
  return decision.denial_codes.map(
    (code) => DENIAL_COPY[code] ?? 'This action is not available yet.',
  );
}

export function firstDenialMessage(decision: PlatformCapabilityDecision): string | null {
  return denialMessages(decision)[0] ?? null;
}
