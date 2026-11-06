import { businessKybRepo } from '../../src/db/repositories/business-kyb.repo.js';
import { BusinessKybRelationship, BusinessKybStatus } from '../../src/types/index.js';

/** Test fixture only. Production account creation does not do this. */
export async function markBusinessKybVerified(accountId: string, userId: string): Promise<void> {
  await businessKybRepo.create({
    accountId,
    applicantUserId: userId,
    legalName: 'Verified Company',
    registrationNumber: accountId.replace(/-/g, '').slice(0, 16),
    country: 'USA',
    applicantRelationship: BusinessKybRelationship.Representative,
    sumsubExternalUserId: `kyb-${accountId}`,
    productIntent: {
      activity: 'trade',
      intendedUse: ['trade'],
      sourceOfFunds: 'operating revenue',
      expectedVolume: 'low',
      currencies: ['USD'],
      regions: ['USA'],
    },
    status: BusinessKybStatus.SumsubApproved,
  });
}
