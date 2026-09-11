-- 022: Ledger attribution for corridor rail orders (Honeycoin and later rails).

ALTER TABLE ledger_events
  ADD COLUMN IF NOT EXISTS rail_order_id UUID REFERENCES rail_orders (id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_events_rail_order
  ON ledger_events (rail_order_id)
  WHERE rail_order_id IS NOT NULL;
