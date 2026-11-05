-- 034: immutable commercial terms and invitation revocation.
--
-- Safe proposal rows are not altered here. A later migration can point a
-- proposal at an effective terms version. Until then, a negotiation write
-- must not update safe_proposals.
--
-- revoked is added for invitations. The new value is not used in this file
-- because PostgreSQL cannot use an enum value added in the same transaction.

ALTER TYPE workspace_invitation_status ADD VALUE IF NOT EXISTS 'revoked';

ALTER TABLE workspace_invitations
  ADD COLUMN purpose TEXT NOT NULL DEFAULT 'member',
  ADD COLUMN accepted_by_user_id UUID REFERENCES end_users (id);

ALTER TABLE workspace_invitations
  ADD CONSTRAINT workspace_invitation_purpose CHECK (purpose IN ('counterparty', 'member'));

ALTER TABLE trade_terms_versions
  ADD COLUMN body JSONB,
  ADD COLUMN body_sha256 TEXT,
  ADD COLUMN importer_signed_by UUID REFERENCES end_users (id),
  ADD COLUMN exporter_signed_by UUID REFERENCES end_users (id);

ALTER TABLE trades
  ADD COLUMN effective_terms_version_id UUID,
  ADD COLUMN funded_cents NUMERIC(78, 0) NOT NULL DEFAULT 0;

ALTER TABLE trades
  ADD CONSTRAINT trades_funded_cents_nonnegative CHECK (funded_cents >= 0);

ALTER TABLE trades
  ADD CONSTRAINT trades_effective_terms_version
  FOREIGN KEY (effective_terms_version_id) REFERENCES trade_terms_versions (id);

UPDATE trade_terms_versions AS version
SET body = jsonb_build_object(
  'funding_deadline', to_char(trade.funding_deadline, 'YYYY-MM-DD'),
  'goods', trade.goods,
  'milestones', COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'dispute_window_days', milestone.dispute_window_days,
        'evidence_kind', milestone.evidence_kind,
        'position', milestone.position,
        'title', milestone.title,
        'usd_cents', milestone.usd_cents::text
      )
      ORDER BY milestone.position
    )
    FROM trade_milestones AS milestone
    WHERE milestone.trade_id = trade.id
  ), '[]'::jsonb),
  'performance_deadline', to_char(trade.performance_deadline, 'YYYY-MM-DD'),
  'reviewer_name', trade.reviewer_name,
  'usd_cents', trade.usd_cents::text
)
FROM trades AS trade
WHERE version.trade_id = trade.id
  AND version.body IS NULL;

ALTER TABLE trade_terms_versions
  ALTER COLUMN body SET NOT NULL;

CREATE OR REPLACE FUNCTION prevent_terms_version_rewrite()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.body IS NOT NULL AND NEW.body IS DISTINCT FROM OLD.body THEN
    RAISE EXCEPTION 'terms version body is immutable';
  END IF;
  IF OLD.body_sha256 IS NOT NULL AND NEW.body_sha256 IS DISTINCT FROM OLD.body_sha256 THEN
    RAISE EXCEPTION 'terms version hash is immutable';
  END IF;
  IF OLD.importer_signed_at IS NOT NULL AND NEW.importer_signed_at IS DISTINCT FROM OLD.importer_signed_at THEN
    RAISE EXCEPTION 'importer commercial signature is immutable';
  END IF;
  IF OLD.exporter_signed_at IS NOT NULL AND NEW.exporter_signed_at IS DISTINCT FROM OLD.exporter_signed_at THEN
    RAISE EXCEPTION 'exporter commercial signature is immutable';
  END IF;
  IF OLD.locked_at IS NOT NULL AND NEW.locked_at IS DISTINCT FROM OLD.locked_at THEN
    RAISE EXCEPTION 'locked terms cannot be edited';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_terms_version_immutable
  BEFORE UPDATE ON trade_terms_versions
  FOR EACH ROW EXECUTE FUNCTION prevent_terms_version_rewrite();

CREATE OR REPLACE FUNCTION prevent_terms_version_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'terms versions are kept';
END;
$$;

CREATE TRIGGER trg_terms_version_no_delete
  BEFORE DELETE ON trade_terms_versions
  FOR EACH ROW EXECUTE FUNCTION prevent_terms_version_delete();

CREATE TABLE trade_safe_signers (
  trade_id             UUID PRIMARY KEY REFERENCES trades (id),
  terms_version_id     UUID NOT NULL REFERENCES trade_terms_versions (id),
  safe_id              UUID REFERENCES safes (id),
  importer_owner       TEXT NOT NULL,
  exporter_owner       TEXT NOT NULL,
  third_owner          TEXT NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT trade_safe_signers_distinct CHECK (
    lower(importer_owner) <> lower(exporter_owner)
    AND lower(importer_owner) <> lower(third_owner)
    AND lower(exporter_owner) <> lower(third_owner)
  )
);
