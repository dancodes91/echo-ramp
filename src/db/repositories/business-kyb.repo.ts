import {
  BusinessKybApplication,
  BusinessKybIntent,
  BusinessKybRelationship,
  BusinessKybStatus,
  BusinessKycCountry,
  ComplianceSubmissionStatus,
} from '../../types/index.js';
import { query } from '../client.js';
import { mapBusinessKybApplication } from '../mappers.js';

export class BusinessKybRepository {
  async create(input: {
    accountId: string;
    applicantUserId: string;
    legalName: string;
    registrationNumber: string;
    country: BusinessKycCountry;
    applicantRelationship: BusinessKybRelationship;
    sumsubExternalUserId: string;
    productIntent: BusinessKybIntent;
    status?: BusinessKybStatus;
  }): Promise<BusinessKybApplication> {
    const result = await query(
      `INSERT INTO business_kyb_applications (
         account_id, applicant_user_id, legal_name, registration_number, country,
         applicant_relationship, sumsub_external_user_id, product_intent, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        input.accountId,
        input.applicantUserId,
        input.legalName,
        input.registrationNumber,
        input.country,
        input.applicantRelationship,
        input.sumsubExternalUserId,
        JSON.stringify(input.productIntent),
        input.status ?? BusinessKybStatus.Collecting,
      ],
    );
    return mapBusinessKybApplication(result.rows[0]);
  }

  async findById(id: string): Promise<BusinessKybApplication | null> {
    const result = await query('SELECT * FROM business_kyb_applications WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapBusinessKybApplication(result.rows[0]);
  }

  async findByAccountId(accountId: string): Promise<BusinessKybApplication | null> {
    const result = await query(
      'SELECT * FROM business_kyb_applications WHERE account_id = $1',
      [accountId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapBusinessKybApplication(result.rows[0]);
  }

  async findByExternalUserId(externalUserId: string): Promise<BusinessKybApplication | null> {
    const result = await query(
      'SELECT * FROM business_kyb_applications WHERE sumsub_external_user_id = $1',
      [externalUserId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapBusinessKybApplication(result.rows[0]);
  }

  async findBySumsubApplicantId(applicantId: string): Promise<BusinessKybApplication | null> {
    const result = await query(
      'SELECT * FROM business_kyb_applications WHERE sumsub_applicant_id = $1',
      [applicantId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapBusinessKybApplication(result.rows[0]);
  }

  async findInProgressByApplicant(userId: string): Promise<BusinessKybApplication | null> {
    const result = await query(
      `SELECT * FROM business_kyb_applications
       WHERE applicant_user_id = $1
         AND status NOT IN ('approved', 'rejected')
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapBusinessKybApplication(result.rows[0]);
  }

  async update(id: string, patch: {
    status?: BusinessKybStatus;
    sumsubApplicantId?: string | null;
    sumsubReviewStatus?: string | null;
    sumsubReviewAnswer?: string | null;
    sumsubReviewRejectType?: string | null;
    partnerStatus?: ComplianceSubmissionStatus;
    rejectionReason?: string | null;
    providerSnapshot?: Record<string, unknown>;
  }): Promise<BusinessKybApplication> {
    const result = await query(
      `UPDATE business_kyb_applications
       SET status = COALESCE($2, status),
           sumsub_applicant_id = COALESCE($3, sumsub_applicant_id),
           sumsub_review_status = COALESCE($4, sumsub_review_status),
           sumsub_review_answer = COALESCE($5, sumsub_review_answer),
           sumsub_review_reject_type = COALESCE($6, sumsub_review_reject_type),
           partner_status = COALESCE($7, partner_status),
           rejection_reason = COALESCE($8, rejection_reason),
           provider_snapshot = COALESCE($9, provider_snapshot),
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.status ?? null,
        patch.sumsubApplicantId ?? null,
        patch.sumsubReviewStatus ?? null,
        patch.sumsubReviewAnswer ?? null,
        patch.sumsubReviewRejectType ?? null,
        patch.partnerStatus ?? null,
        patch.rejectionReason ?? null,
        patch.providerSnapshot ? JSON.stringify(patch.providerSnapshot) : null,
      ],
    );
    if (result.rowCount === 0) {
      throw new Error(`Business KYB application not found: ${id}`);
    }
    return mapBusinessKybApplication(result.rows[0]);
  }
}

export const businessKybRepo = new BusinessKybRepository();
