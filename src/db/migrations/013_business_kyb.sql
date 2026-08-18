-- Account-scoped business KYB applications (Sumsub company + Lydiam partner gate)

CREATE TYPE business_kyb_status AS ENUM (
  'collecting',
  'submitted',
  'pending',
  'awaiting_user',
  'on_hold',
  'retry_required',
  'sumsub_approved',
  'partner_review',
  'approved',
  'rejected'
);

CREATE TYPE business_kyb_relationship AS ENUM (
  'representative',
  'director',
  'ubo'
);

CREATE TABLE business_kyb_applications (
  id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id                  UUID NOT NULL UNIQUE REFERENCES accounts (id),
  applicant_user_id           UUID NOT NULL REFERENCES end_users (id),
  legal_name                  VARCHAR(255) NOT NULL,
  registration_number         VARCHAR(64) NOT NULL,
  country                     CHAR(3) NOT NULL,
  applicant_relationship      business_kyb_relationship NOT NULL,
  sumsub_applicant_id         VARCHAR(255),
  sumsub_external_user_id     VARCHAR(255) NOT NULL,
  status                      business_kyb_status NOT NULL DEFAULT 'collecting',
  sumsub_review_status        VARCHAR(64),
  sumsub_review_answer        VARCHAR(16),
  sumsub_review_reject_type   VARCHAR(32),
  partner_status              compliance_submission_status NOT NULL DEFAULT 'pending',
  product_intent              JSONB NOT NULL DEFAULT '{}',
  rejection_reason            TEXT,
  provider_snapshot           JSONB NOT NULL DEFAULT '{}',
  version                     INTEGER NOT NULL DEFAULT 1,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_business_kyb_country CHECK (country IN ('GBR', 'USA', 'IMN'))
);

CREATE INDEX idx_business_kyb_applicant ON business_kyb_applications (applicant_user_id);
CREATE INDEX idx_business_kyb_sumsub ON business_kyb_applications (sumsub_applicant_id);
CREATE UNIQUE INDEX uq_business_kyb_external
  ON business_kyb_applications (sumsub_external_user_id);

CREATE INDEX idx_business_kyb_in_progress
  ON business_kyb_applications (applicant_user_id)
  WHERE status NOT IN ('approved', 'rejected');
