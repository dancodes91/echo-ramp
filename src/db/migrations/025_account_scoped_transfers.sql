-- Platform transfers are account-scoped and do not belong to the ramp-session
-- state machine. Widget/ramp transfers continue to carry a session_id.
ALTER TABLE transfers
  ALTER COLUMN session_id DROP NOT NULL;

ALTER TABLE transfers
  ADD CONSTRAINT transfers_scope_check
  CHECK (session_id IS NOT NULL OR source_account_id IS NOT NULL);
