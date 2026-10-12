-- Provider-neutral identity capture. This is deliberately separate from
-- provider_connections, which represents rail-specific onboarding.

CREATE TABLE identity_capture_records (
  id                        UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  subject_type              VARCHAR(16) NOT NULL,
  user_id                   UUID REFERENCES end_users (id),
  account_id                UUID REFERENCES accounts (id),
  provider                  VARCHAR(50) NOT NULL,
  provider_subject_id       VARCHAR(255) NOT NULL,
  provider_external_user_id VARCHAR(255),
  level                     VARCHAR(32),
  status                    VARCHAR(32) NOT NULL,
  provider_status           VARCHAR(128),
  review_answer             VARCHAR(32),
  review_reject_type        VARCHAR(64),
  metadata                  JSONB NOT NULL DEFAULT '{}',
  version                   INTEGER NOT NULL DEFAULT 1,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_identity_capture_subject
    CHECK (
      (subject_type = 'individual' AND user_id IS NOT NULL AND account_id IS NULL)
      OR
      (subject_type = 'business' AND account_id IS NOT NULL AND user_id IS NULL)
    ),
  CONSTRAINT chk_identity_capture_status
    CHECK (status IN (
      'pending', 'awaiting_user', 'on_hold', 'retry_required', 'approved', 'rejected'
    )),
  CONSTRAINT uq_identity_capture_provider_subject
    UNIQUE (provider, provider_subject_id)
);

CREATE UNIQUE INDEX uq_identity_capture_provider_user
  ON identity_capture_records (provider, user_id)
  WHERE subject_type = 'individual';

CREATE UNIQUE INDEX uq_identity_capture_provider_account
  ON identity_capture_records (provider, account_id)
  WHERE subject_type = 'business';

CREATE INDEX idx_identity_capture_external_user
  ON identity_capture_records (provider, provider_external_user_id);

INSERT INTO identity_capture_records (
  subject_type,
  user_id,
  provider,
  provider_subject_id,
  provider_external_user_id,
  level,
  status,
  metadata,
  created_at,
  updated_at
)
SELECT
  'individual',
  user_id,
  'sumsub',
  sumsub_applicant_id,
  user_id::text,
  level::text,
  status::text,
  '{"backfilled_from":"sumsub_kyc_profiles"}'::jsonb,
  created_at,
  updated_at
FROM sumsub_kyc_profiles
ON CONFLICT DO NOTHING;

INSERT INTO identity_capture_records (
  subject_type,
  account_id,
  provider,
  provider_subject_id,
  provider_external_user_id,
  status,
  provider_status,
  review_answer,
  review_reject_type,
  metadata,
  created_at,
  updated_at
)
SELECT
  'business',
  account_id,
  'sumsub',
  sumsub_applicant_id,
  sumsub_external_user_id,
  CASE status::text
    WHEN 'awaiting_user' THEN 'awaiting_user'
    WHEN 'on_hold' THEN 'on_hold'
    WHEN 'retry_required' THEN 'retry_required'
    WHEN 'sumsub_approved' THEN 'approved'
    WHEN 'approved' THEN 'approved'
    WHEN 'rejected' THEN 'rejected'
    ELSE 'pending'
  END,
  sumsub_review_status,
  sumsub_review_answer,
  sumsub_review_reject_type,
  '{"backfilled_from":"business_kyb_applications"}'::jsonb,
  created_at,
  updated_at
FROM business_kyb_applications
WHERE sumsub_applicant_id IS NOT NULL
ON CONFLICT DO NOTHING;
