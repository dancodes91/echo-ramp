import type { BusinessCompliancePack, CompliancePack } from '../adapter.types.js';
import type { LydiamBusinessPack, LydiamIndividualPack } from './lydiam-api.types.js';

export function toLydiamBusinessCompliancePack(pack: BusinessCompliancePack): LydiamBusinessPack {
  return {
    kind: 'business',
    external_user_id: pack.userId,
    external_account_id: pack.accountId,
    sumsub_applicant_id: pack.sumsubApplicantId,
    company: {
      legal_name: pack.legalName,
      registration_number: pack.registrationNumber,
      country: pack.country,
      applicant_relationship: pack.applicantRelationship,
      intent: pack.intent,
    },
  };
}

/** Maps Echo internal CompliancePack → Lydiam programme JSON schema (v1). */
export function toLydiamCompliancePack(pack: CompliancePack): LydiamIndividualPack {
  return {
    external_user_id: pack.userId,
    sumsub_applicant_id: pack.sumsubApplicantId,
    individual: {
      first_name: pack.firstName,
      last_name: pack.lastName,
      date_of_birth: pack.dateOfBirth,
      nationality: pack.nationality,
      document_type: pack.documentType,
      address: {
        line1: pack.addressLine1,
        city: pack.city,
        postcode: pack.postcode,
        country: pack.country,
      },
    },
  };
}

export function mapLydiamSubmissionStatus(
  status: string,
): 'pending' | 'approved' | 'rejected' | 'review' {
  switch (status) {
    case 'approved':
    case 'cleared':
      return 'approved';
    case 'rejected':
    case 'denied':
      return 'rejected';
    case 'review':
    case 'in_review':
      return 'review';
    default:
      return 'pending';
  }
}

export function mapLydiamComplianceStatus(
  status?: string,
): 'pending' | 'cleared' | 'rejected' | undefined {
  if (!status) {
    return undefined;
  }
  switch (status) {
    case 'cleared':
    case 'approved':
      return 'cleared';
    case 'rejected':
    case 'denied':
      return 'rejected';
    default:
      return 'pending';
  }
}
