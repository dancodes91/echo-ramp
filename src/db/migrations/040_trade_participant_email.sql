-- Matches every other token-amount table where 039 ran before it used SMALLINT.
ALTER TABLE trade_direct_fundings ALTER COLUMN decimals TYPE SMALLINT;

-- A guest added to a trade by email is told by email. One message per participant.
ALTER TABLE outbound_emails
  ADD COLUMN participant_id UUID REFERENCES trade_participants (id);

ALTER TABLE outbound_emails DROP CONSTRAINT outbound_emails_purpose;
ALTER TABLE outbound_emails
  ADD CONSTRAINT outbound_emails_purpose CHECK (
    (purpose = 'workspace_invitation' AND invitation_id IS NOT NULL AND participant_id IS NULL)
    OR (purpose = 'trade_participant' AND participant_id IS NOT NULL AND invitation_id IS NULL)
  );

CREATE INDEX idx_outbound_emails_participant ON outbound_emails (participant_id);
