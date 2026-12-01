-- Commodity catalogue on a server trade.
-- A schedule is a signed list of gates. A gate stores evidence and a record.
-- Nothing in this migration creates a Safe proposal or moves a balance.
-- usd_cents stays an integer count of USD cents.

ALTER TABLE trades
  ADD COLUMN flow_template TEXT,
  ADD COLUMN custody_route TEXT,
  ADD COLUMN custody_holder TEXT NOT NULL DEFAULT '',
  ADD COLUMN catalogue_financed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN include_conditional BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN selected_modules TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN arbiter_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN arbiter_email TEXT NOT NULL DEFAULT '';

ALTER TABLE trades
  ADD CONSTRAINT trades_flow_template CHECK (flow_template IS NULL OR flow_template IN ('A', 'B', 'C')),
  ADD CONSTRAINT trades_custody_route CHECK (
    custody_route IS NULL OR custody_route IN ('bank_fiat', 'regulated_stablecoin')
  );

CREATE TABLE trade_legal_legs (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id        UUID NOT NULL REFERENCES trades (id),
  position        SMALLINT NOT NULL CHECK (position IN (1, 2)),
  goods           TEXT NOT NULL,
  usd_cents       NUMERIC(78, 0) NOT NULL CHECK (usd_cents > 0),
  quantity        TEXT NOT NULL,
  incoterm        TEXT NOT NULL,
  load_port       TEXT NOT NULL,
  discharge_port  TEXT NOT NULL,
  UNIQUE (trade_id, position)
);

CREATE TABLE trade_reconciliation_checks (
  id        UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id  UUID NOT NULL REFERENCES trades (id),
  check_id  TEXT NOT NULL CHECK (check_id IN ('R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07')),
  status    TEXT NOT NULL CHECK (status IN ('open', 'passed', 'not_applicable')),
  note      TEXT NOT NULL DEFAULT '',
  UNIQUE (trade_id, check_id)
);

CREATE TABLE trade_schedule_versions (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id            UUID NOT NULL REFERENCES trades (id),
  version             INTEGER NOT NULL CHECK (version > 0),
  body_sha256         TEXT NOT NULL,
  importer_signed_at  TIMESTAMPTZ,
  importer_signed_by  UUID,
  exporter_signed_at  TIMESTAMPTZ,
  exporter_signed_by  UUID,
  locked_at           TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (trade_id, version)
);

CREATE INDEX idx_trade_schedule_versions_trade ON trade_schedule_versions (trade_id, version);

CREATE TABLE trade_schedule_gates (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  schedule_version_id  UUID NOT NULL REFERENCES trade_schedule_versions (id),
  position             INTEGER NOT NULL CHECK (position > 0),
  catalogue_id         TEXT NOT NULL,
  leg_position         SMALLINT NOT NULL CHECK (leg_position IN (1, 2)),
  module               TEXT NOT NULL,
  title                TEXT NOT NULL,
  optional             BOOLEAN NOT NULL,
  depends_on           TEXT,
  business_day_note    TEXT NOT NULL,
  objection_days       SMALLINT NOT NULL DEFAULT 1,
  usd_cents            NUMERIC(78, 0) NOT NULL DEFAULT 0 CHECK (usd_cents >= 0),
  result               TEXT NOT NULL DEFAULT 'open' CHECK (result IN ('open', 'pass', 'fail', 'adjust')),
  result_note          TEXT NOT NULL DEFAULT '',
  objection_note       TEXT,
  objection_opened_at  TIMESTAMPTZ,
  arbiter_direction    TEXT CHECK (
    arbiter_direction IS NULL OR arbiter_direction IN ('release', 'partial', 'hold', 'refund')
  ),
  arbiter_note         TEXT NOT NULL DEFAULT '',
  document_id          UUID REFERENCES trade_documents (id),
  evidence_sha256      TEXT,
  frozen               BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (schedule_version_id, position),
  UNIQUE (schedule_version_id, catalogue_id, leg_position)
);

CREATE INDEX idx_trade_schedule_gates_version ON trade_schedule_gates (schedule_version_id, position);
