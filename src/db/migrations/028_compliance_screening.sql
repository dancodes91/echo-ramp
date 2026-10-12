CREATE TABLE compliance_subject_screenings (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type        VARCHAR(16) NOT NULL,
  user_id             UUID REFERENCES end_users (id),
  account_id          UUID REFERENCES accounts (id),
  provider            VARCHAR(64) NOT NULL,
  provider_reference  VARCHAR(255),
  decision            VARCHAR(16) NOT NULL,
  reason_codes        JSONB NOT NULL DEFAULT '[]',
  screened_at         TIMESTAMPTZ NOT NULL,
  expires_at          TIMESTAMPTZ NOT NULL,
  idempotency_key     VARCHAR(255) NOT NULL UNIQUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_subject_screening_owner CHECK (
    (subject_type = 'individual' AND user_id IS NOT NULL AND account_id IS NULL) OR
    (subject_type = 'business' AND account_id IS NOT NULL AND user_id IS NULL)
  ),
  CONSTRAINT chk_subject_screening_decision CHECK (
    decision IN ('clear', 'review', 'blocked', 'pending', 'error')
  )
);

CREATE UNIQUE INDEX uq_current_individual_screening
  ON compliance_subject_screenings (user_id)
  WHERE subject_type = 'individual';

CREATE UNIQUE INDEX uq_current_business_screening
  ON compliance_subject_screenings (account_id)
  WHERE subject_type = 'business';

CREATE TABLE compliance_screening_events (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  screening_id        UUID REFERENCES compliance_subject_screenings (id),
  subject_type        VARCHAR(16),
  user_id             UUID REFERENCES end_users (id),
  account_id          UUID REFERENCES accounts (id),
  transfer_id         UUID REFERENCES transfers (id),
  chain               VARCHAR(64),
  address             VARCHAR(255),
  address_role        VARCHAR(16),
  provider            VARCHAR(64) NOT NULL,
  provider_reference  VARCHAR(255),
  decision            VARCHAR(16) NOT NULL,
  reason_codes        JSONB NOT NULL DEFAULT '[]',
  idempotency_key     VARCHAR(255) NOT NULL UNIQUE,
  external_event_id   VARCHAR(512),
  screened_at         TIMESTAMPTZ NOT NULL,
  expires_at          TIMESTAMPTZ NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_screening_event_decision CHECK (
    decision IN ('clear', 'review', 'blocked', 'pending', 'error')
  ),
  CONSTRAINT uq_screening_external_event UNIQUE (provider, external_event_id)
);

CREATE TABLE wallet_address_screenings (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id         UUID NOT NULL REFERENCES transfers (id),
  chain               VARCHAR(64) NOT NULL,
  address             VARCHAR(255) NOT NULL,
  address_role        VARCHAR(16) NOT NULL,
  provider            VARCHAR(64) NOT NULL,
  provider_reference  VARCHAR(255),
  decision            VARCHAR(16) NOT NULL,
  reason_codes        JSONB NOT NULL DEFAULT '[]',
  idempotency_key     VARCHAR(255) NOT NULL UNIQUE,
  screened_at         TIMESTAMPTZ NOT NULL,
  expires_at          TIMESTAMPTZ NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_wallet_screening_role CHECK (address_role IN ('source', 'destination')),
  CONSTRAINT chk_wallet_screening_decision CHECK (
    decision IN ('clear', 'review', 'blocked', 'pending', 'error')
  )
);

CREATE OR REPLACE FUNCTION reject_immutable_screening_change()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER compliance_screening_events_immutable
  BEFORE UPDATE OR DELETE ON compliance_screening_events
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_screening_change();

CREATE TRIGGER wallet_address_screenings_immutable
  BEFORE UPDATE OR DELETE ON wallet_address_screenings
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_screening_change();
