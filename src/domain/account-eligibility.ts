import {
  AccountAccessRole,
  AccountStatus,
  AccountType,
  MovementCapability,
  ProviderConnectionStatus,
  VerificationStatus,
} from '../types/index.js';

export enum AccountCapability {
  Read = 'account.read',
  Manage = 'account.manage',
  SetupIdentity = 'setup.identity',
  SetupKyb = 'setup.kyb',
  SetupWallet = 'setup.wallet',
  SetupFiatProvider = 'setup.fiat_provider',
  MoveMoney = 'money.move',
  WalletTransfer = 'wallet.transfer',
  FiatIn = 'fiat.in',
  FiatOut = 'fiat.out',
}

export enum EligibilityDenialCode {
  InsufficientRole = 'insufficient_role',
  AccountNotActive = 'account_not_active',
  AccountClosed = 'account_closed',
  AccountSuspended = 'account_suspended',
  AccountSuspensionStatusRequired = 'account_suspension_status_required',
  PersonalVerificationRequired = 'personal_verification_required',
  KybPackSubmissionRequired = 'kyb_pack_submission_required',
  SanctionsClearanceRequired = 'sanctions_clearance_required',
  ProviderConnectionRequired = 'provider_connection_required',
  ProviderConnectionInactive = 'provider_connection_inactive',
  ProviderVerificationRequired = 'provider_verification_required',
  ProviderCapabilityMissing = 'provider_capability_missing',
}

export type SanctionsEligibility = 'unknown' | 'pending' | 'cleared' | 'blocked';

export interface ProviderActionEligibility {
  readonly status: ProviderConnectionStatus | null;
  readonly verificationStatus: VerificationStatus | null;
  readonly grantedCapabilities: readonly MovementCapability[];
}

/**
 * Provider-neutral facts only. Repositories and provider adapters map into
 * these inputs; the policy never depends on an SDK or provider response.
 */
export interface AccountEligibilityInput {
  readonly accountType: AccountType;
  readonly accountStatus: AccountStatus;
  readonly role: AccountAccessRole;
  /** Null until a generic account restriction store is authoritative. */
  readonly suspended: boolean | null;
  readonly personalVerification: VerificationStatus;
  readonly kybPackSubmitted: boolean;
  readonly sanctions: SanctionsEligibility;
  readonly fiatInProvider?: ProviderActionEligibility | null;
  readonly fiatOutProvider?: ProviderActionEligibility | null;
}

export interface AccountCapabilityDecision {
  readonly allowed: boolean;
  readonly denialCodes: readonly EligibilityDenialCode[];
}

export type AccountCapabilityMatrix = Readonly<
  Record<AccountCapability, AccountCapabilityDecision>
>;

export interface AccountEligibilityPolicy {
  readonly enforceWalletEligibility: boolean;
  readonly enforceFiatProviderEligibility: boolean;
  readonly allowPendingBusinessWallet: boolean;
  readonly enforceSuspensionEligibility: boolean;
  readonly enforceSanctionsEligibility: boolean;
}

/** Enforces every authoritative eligibility input available today. */
export const CURRENT_ACCOUNT_ELIGIBILITY_POLICY: AccountEligibilityPolicy = {
  enforceWalletEligibility: true,
  enforceFiatProviderEligibility: true,
  allowPendingBusinessWallet: true,
  enforceSuspensionEligibility: true,
  enforceSanctionsEligibility: true,
};

export const TARGET_ACCOUNT_ELIGIBILITY_POLICY: AccountEligibilityPolicy = {
  enforceWalletEligibility: true,
  enforceFiatProviderEligibility: true,
  allowPendingBusinessWallet: true,
  enforceSuspensionEligibility: true,
  enforceSanctionsEligibility: true,
};

const ROLE_RANK: Readonly<Record<AccountAccessRole, number>> = {
  [AccountAccessRole.Viewer]: 0,
  [AccountAccessRole.Admin]: 1,
  [AccountAccessRole.Owner]: 2,
};

function decide(denialCodes: readonly EligibilityDenialCode[]): AccountCapabilityDecision {
  const uniqueDenials = [...new Set(denialCodes)];
  return { allowed: uniqueDenials.length === 0, denialCodes: uniqueDenials };
}

function roleDenials(
  role: AccountAccessRole,
  minimum: AccountAccessRole,
): EligibilityDenialCode[] {
  return ROLE_RANK[role] >= ROLE_RANK[minimum]
    ? []
    : [EligibilityDenialCode.InsufficientRole];
}

function setupDenials(input: AccountEligibilityInput): EligibilityDenialCode[] {
  return [
    ...roleDenials(input.role, AccountAccessRole.Admin),
    ...(input.accountStatus === AccountStatus.Closed
      ? [EligibilityDenialCode.AccountClosed]
      : input.accountStatus === AccountStatus.Suspended
        ? [EligibilityDenialCode.AccountSuspended]
      : []),
  ];
}

function movementDenials(input: AccountEligibilityInput): EligibilityDenialCode[] {
  return [
    ...roleDenials(input.role, AccountAccessRole.Admin),
    ...(input.accountStatus === AccountStatus.Closed
      ? [EligibilityDenialCode.AccountClosed]
      : input.accountStatus === AccountStatus.Suspended
        ? [EligibilityDenialCode.AccountSuspended]
      : input.accountStatus !== AccountStatus.Active
        ? [EligibilityDenialCode.AccountNotActive]
        : []),
  ];
}

function walletLifecycleDenials(input: AccountEligibilityInput): EligibilityDenialCode[] {
  return [
    ...roleDenials(input.role, AccountAccessRole.Admin),
    ...(input.accountStatus === AccountStatus.Closed
      ? [EligibilityDenialCode.AccountClosed]
      : input.accountStatus === AccountStatus.Suspended
        ? [EligibilityDenialCode.AccountSuspended]
      : input.accountStatus === AccountStatus.Active ||
          (input.accountType === AccountType.Business &&
            input.accountStatus === AccountStatus.Pending)
        ? []
        : [EligibilityDenialCode.AccountNotActive]),
  ];
}

function walletEligibilityDenials(
  input: AccountEligibilityInput,
  policy: AccountEligibilityPolicy,
): EligibilityDenialCode[] {
  return [
    ...(policy.enforceSuspensionEligibility
      ? input.suspended === true
        ? [EligibilityDenialCode.AccountSuspended]
        : input.suspended === null
          ? [EligibilityDenialCode.AccountSuspensionStatusRequired]
          : []
      : []),
    ...(input.personalVerification === VerificationStatus.Approved
      ? []
      : [EligibilityDenialCode.PersonalVerificationRequired]),
    ...(input.accountType === AccountType.Business && !input.kybPackSubmitted
      ? [EligibilityDenialCode.KybPackSubmissionRequired]
      : []),
    ...(policy.enforceSanctionsEligibility && input.sanctions !== 'cleared'
      ? [EligibilityDenialCode.SanctionsClearanceRequired]
      : []),
  ];
}

function providerDenials(
  provider: ProviderActionEligibility | null | undefined,
  capability: MovementCapability,
): EligibilityDenialCode[] {
  if (!provider) {
    return [EligibilityDenialCode.ProviderConnectionRequired];
  }
  return [
    ...(provider.status === ProviderConnectionStatus.Active
      ? []
      : [EligibilityDenialCode.ProviderConnectionInactive]),
    ...(provider.verificationStatus === VerificationStatus.Approved
      ? []
      : [EligibilityDenialCode.ProviderVerificationRequired]),
    ...(provider.grantedCapabilities.includes(capability)
      ? []
      : [EligibilityDenialCode.ProviderCapabilityMissing]),
  ];
}

export function evaluateAccountCapabilities(
  input: AccountEligibilityInput,
  policy: AccountEligibilityPolicy = CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
): AccountCapabilityMatrix {
  const setup = setupDenials(input);
  const movement = movementDenials(input);
  const walletLifecycle = policy.allowPendingBusinessWallet
    ? walletLifecycleDenials(input)
    : movement;
  const walletEligibility = policy.enforceWalletEligibility
    ? walletEligibilityDenials(input, policy)
    : [];
  const wallet = [
    ...walletLifecycle,
    ...walletEligibility,
  ];
  const fiatIn = [
    ...wallet,
    ...(policy.enforceFiatProviderEligibility
      ? providerDenials(input.fiatInProvider, MovementCapability.FiatIn)
      : []),
  ];
  const fiatOut = [
    ...wallet,
    ...(policy.enforceFiatProviderEligibility
      ? providerDenials(input.fiatOutProvider, MovementCapability.FiatOut)
      : []),
  ];

  return {
    [AccountCapability.Read]: decide([]),
    [AccountCapability.Manage]: decide(setup),
    [AccountCapability.SetupIdentity]: decide(setup),
    [AccountCapability.SetupKyb]: decide(setup),
    [AccountCapability.SetupWallet]: decide(setup),
    [AccountCapability.SetupFiatProvider]: decide(setup),
    [AccountCapability.MoveMoney]: decide(movement),
    [AccountCapability.WalletTransfer]: decide(wallet),
    [AccountCapability.FiatIn]: decide(fiatIn),
    [AccountCapability.FiatOut]: decide(fiatOut),
  };
}
