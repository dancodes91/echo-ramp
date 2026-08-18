/** Echo ↔ Lydiam programme API contract (sandbox/live). Partner TBC — versioned for adapter swap. */

export interface LydiamIndividualPack {
  external_user_id: string;
  sumsub_applicant_id: string;
  individual: {
    first_name: string;
    last_name: string;
    date_of_birth: string;
    nationality: string;
    document_type?: string;
    address: {
      line1: string;
      city: string;
      postcode: string;
      country: string;
    };
  };
}

export interface LydiamBusinessPack {
  kind: 'business';
  external_user_id: string;
  external_account_id: string;
  sumsub_applicant_id: string;
  company: {
    legal_name: string;
    registration_number: string;
    country: string;
    applicant_relationship: string;
    intent: Record<string, unknown>;
  };
}

export interface LydiamComplianceSubmissionResponse {
  submission_id: string;
  external_ref: string;
  status: 'pending' | 'approved' | 'rejected' | 'review';
}

export interface LydiamQuoteRequest {
  pair: string;
  direction: 'on_ramp' | 'off_ramp';
  fiat_amount: string;
  corridor: string;
}

export interface LydiamQuoteResponse {
  quote_id: string;
  desk_rate: string;
  crypto_amount: string;
  expires_at: string;
}

export interface LydiamOrderRequest {
  quote_id: string;
  session_id: string;
  direction: 'on_ramp' | 'off_ramp';
  fiat_amount: string;
  crypto_amount: string;
}

export interface LydiamOrderResponse {
  order_id: string;
  status: string;
  programme_deposit_address?: string;
  compliance_status?: 'pending' | 'cleared' | 'rejected';
}

export interface LydiamOrderStatusResponse {
  order_id: string;
  status: string;
  compliance_status?: 'pending' | 'cleared' | 'rejected';
  crypto_received?: boolean;
  tx_hash?: string;
}

export interface LydiamCryptoDepositRequest {
  tx_hash: string;
}
