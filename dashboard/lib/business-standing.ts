export type BusinessVerification = 'unverified' | 'kyb_verified';
export type RhezaFinancialAccess = 'unavailable' | 'eligible';

export function rhezaStanding(
  accountStatus: string,
  kybStatus: string | null | undefined,
): { verification: BusinessVerification; financialAccess: RhezaFinancialAccess } {
  const verification: BusinessVerification =
    kybStatus === 'sumsub_approved' || kybStatus === 'approved' ? 'kyb_verified' : 'unverified';
  const financialAccess: RhezaFinancialAccess =
    accountStatus === 'active' && verification === 'kyb_verified' ? 'eligible' : 'unavailable';
  return { verification, financialAccess };
}

export function verificationLabel(verification: BusinessVerification | undefined): string {
  return verification === 'kyb_verified' ? 'KYB verified' : 'Unverified';
}

export function financialEligibilityLabel(access: RhezaFinancialAccess | undefined): string {
  return access === 'eligible' ? 'Rheza financial eligibility met' : 'Rheza financial eligibility unavailable';
}

export function counterpartyStandingSuffix(
  verification: BusinessVerification | undefined,
  access: RhezaFinancialAccess | undefined,
): string {
  if (!verification && !access) {
    return '';
  }
  return ` · ${verificationLabel(verification)} · ${financialEligibilityLabel(access)}`;
}
