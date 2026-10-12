import { describe, expect, it } from 'vitest';

import {
  AccountCapability,
  EligibilityDenialCode,
  CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
  TARGET_ACCOUNT_ELIGIBILITY_POLICY,
  evaluateAccountCapabilities,
  type AccountEligibilityInput,
} from '../../src/domain/account-eligibility.js';
import {
  AccountAccessRole,
  AccountStatus,
  AccountType,
  MovementCapability,
  ProviderConnectionStatus,
  VerificationStatus,
} from '../../src/types/index.js';

function eligibleInput(
  overrides: Partial<AccountEligibilityInput> = {},
): AccountEligibilityInput {
  return {
    accountType: AccountType.Personal,
    accountStatus: AccountStatus.Active,
    role: AccountAccessRole.Owner,
    suspended: false,
    personalVerification: VerificationStatus.Approved,
    kybPackSubmitted: false,
    sanctions: 'cleared',
    fiatInProvider: {
      status: ProviderConnectionStatus.Active,
      verificationStatus: VerificationStatus.Approved,
      grantedCapabilities: [MovementCapability.FiatIn],
    },
    fiatOutProvider: {
      status: ProviderConnectionStatus.Active,
      verificationStatus: VerificationStatus.Approved,
      grantedCapabilities: [MovementCapability.FiatOut],
    },
    ...overrides,
  };
}

describe('account eligibility policy matrix', () => {
  it.each([
    {
      name: 'owner',
      role: AccountAccessRole.Owner,
      canRead: true,
      canSetup: true,
      canMove: true,
    },
    {
      name: 'admin',
      role: AccountAccessRole.Admin,
      canRead: true,
      canSetup: true,
      canMove: true,
    },
    {
      name: 'viewer',
      role: AccountAccessRole.Viewer,
      canRead: true,
      canSetup: false,
      canMove: false,
    },
  ])('applies least privilege for $name under the compatibility policy', (row) => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({ role: row.role }),
      CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(matrix[AccountCapability.Read].allowed).toBe(row.canRead);
    expect(matrix[AccountCapability.SetupWallet].allowed).toBe(row.canSetup);
    expect(matrix[AccountCapability.MoveMoney].allowed).toBe(row.canMove);
  });

  it('allows setup on pending accounts but preserves the active-account money gate', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({ accountStatus: AccountStatus.Pending }),
    );

    expect(matrix[AccountCapability.SetupIdentity].allowed).toBe(true);
    expect(matrix[AccountCapability.SetupKyb].allowed).toBe(true);
    expect(matrix[AccountCapability.MoveMoney]).toEqual({
      allowed: false,
      denialCodes: [EligibilityDenialCode.AccountNotActive],
    });
  });

  it('denies setup and movement after account closure', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({ accountStatus: AccountStatus.Closed }),
    );

    expect(matrix[AccountCapability.SetupWallet].denialCodes).toEqual([
      EligibilityDenialCode.AccountClosed,
    ]);
    expect(matrix[AccountCapability.MoveMoney].denialCodes).toEqual([
      EligibilityDenialCode.AccountClosed,
    ]);
  });

  it('enforces current identity, suspension, and authoritative sanctions', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({
        suspended: null,
        personalVerification: VerificationStatus.NotStarted,
        sanctions: 'unknown',
      }),
      CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(matrix[AccountCapability.WalletTransfer].denialCodes).toEqual([
      EligibilityDenialCode.AccountSuspensionStatusRequired,
      EligibilityDenialCode.PersonalVerificationRequired,
      EligibilityDenialCode.SanctionsClearanceRequired,
    ]);
    expect(matrix[AccountCapability.FiatIn].denialCodes).toEqual([
      EligibilityDenialCode.AccountSuspensionStatusRequired,
      EligibilityDenialCode.PersonalVerificationRequired,
      EligibilityDenialCode.SanctionsClearanceRequired,
    ]);
  });

  it('treats suspended account status as a global restriction', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({
        accountStatus: AccountStatus.Suspended,
        suspended: true,
      }),
    );

    expect(matrix[AccountCapability.SetupWallet].denialCodes).toEqual([
      EligibilityDenialCode.AccountSuspended,
    ]);
    expect(matrix[AccountCapability.MoveMoney].denialCodes).toEqual([
      EligibilityDenialCode.AccountSuspended,
    ]);
    expect(matrix[AccountCapability.WalletTransfer].denialCodes).toEqual([
      EligibilityDenialCode.AccountSuspended,
    ]);
  });

  it.each([
    {
      name: 'personal verification',
      input: { personalVerification: VerificationStatus.Pending },
      denial: EligibilityDenialCode.PersonalVerificationRequired,
    },
    {
      name: 'suspension',
      input: { suspended: true },
      denial: EligibilityDenialCode.AccountSuspended,
    },
    {
      name: 'unknown suspension state',
      input: { suspended: null },
      denial: EligibilityDenialCode.AccountSuspensionStatusRequired,
    },
    {
      name: 'sanctions clearance',
      input: { sanctions: 'pending' as const },
      denial: EligibilityDenialCode.SanctionsClearanceRequired,
    },
  ])('denies target wallet eligibility without $name', ({ input, denial }) => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput(input),
      TARGET_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(matrix[AccountCapability.WalletTransfer].allowed).toBe(false);
    expect(matrix[AccountCapability.WalletTransfer].denialCodes).toContain(denial);
  });

  it('requires a submitted Echo KYB pack for target business wallet eligibility', () => {
    const denied = evaluateAccountCapabilities(
      eligibleInput({
        accountType: AccountType.Business,
        kybPackSubmitted: false,
      }),
      TARGET_ACCOUNT_ELIGIBILITY_POLICY,
    );
    const allowed = evaluateAccountCapabilities(
      eligibleInput({
        accountType: AccountType.Business,
        kybPackSubmitted: true,
      }),
      TARGET_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(denied[AccountCapability.WalletTransfer].denialCodes).toContain(
      EligibilityDenialCode.KybPackSubmissionRequired,
    );
    expect(allowed[AccountCapability.WalletTransfer].allowed).toBe(true);
  });

  it('allows an eligible pending business wallet and independently approved fiat provider', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({
        accountType: AccountType.Business,
        accountStatus: AccountStatus.Pending,
        kybPackSubmitted: true,
      }),
      TARGET_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(matrix[AccountCapability.WalletTransfer]).toEqual({
      allowed: true,
      denialCodes: [],
    });
    expect(matrix[AccountCapability.MoveMoney].denialCodes).toContain(
      EligibilityDenialCode.AccountNotActive,
    );
    expect(matrix[AccountCapability.FiatIn]).toEqual({
      allowed: true,
      denialCodes: [],
    });
  });

  it('uses wallet eligibility rather than provider KYB for a pending business wallet', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({
        accountType: AccountType.Business,
        accountStatus: AccountStatus.Pending,
        kybPackSubmitted: true,
        sanctions: 'cleared',
        fiatInProvider: null,
        fiatOutProvider: null,
      }),
      CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(matrix[AccountCapability.WalletTransfer]).toEqual({
      allowed: true,
      denialCodes: [],
    });
    expect(matrix[AccountCapability.FiatIn].denialCodes).toContain(
      EligibilityDenialCode.ProviderConnectionRequired,
    );
  });

  it('does not let one provider direction authorize another fiat mutation', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({
        fiatInProvider: {
          status: ProviderConnectionStatus.Active,
          verificationStatus: VerificationStatus.Approved,
          grantedCapabilities: [MovementCapability.FiatOut],
        },
      }),
      CURRENT_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(matrix[AccountCapability.FiatIn].denialCodes).toEqual([
      EligibilityDenialCode.ProviderCapabilityMissing,
    ]);
    expect(matrix[AccountCapability.FiatOut].allowed).toBe(true);
  });

  it('keeps a closed business denied under the target policy', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({
        accountType: AccountType.Business,
        accountStatus: AccountStatus.Closed,
        kybPackSubmitted: true,
      }),
      TARGET_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(matrix[AccountCapability.WalletTransfer].denialCodes).toContain(
      EligibilityDenialCode.AccountClosed,
    );
  });

  it('evaluates fiat eligibility independently per provider capability', () => {
    const matrix = evaluateAccountCapabilities(
      eligibleInput({
        fiatInProvider: null,
        fiatOutProvider: {
          status: ProviderConnectionStatus.Suspended,
          verificationStatus: VerificationStatus.Pending,
          grantedCapabilities: [],
        },
      }),
      TARGET_ACCOUNT_ELIGIBILITY_POLICY,
    );

    expect(matrix[AccountCapability.FiatIn].denialCodes).toEqual([
      EligibilityDenialCode.ProviderConnectionRequired,
    ]);
    expect(matrix[AccountCapability.FiatOut].denialCodes).toEqual([
      EligibilityDenialCode.ProviderConnectionInactive,
      EligibilityDenialCode.ProviderVerificationRequired,
      EligibilityDenialCode.ProviderCapabilityMissing,
    ]);
  });
});
