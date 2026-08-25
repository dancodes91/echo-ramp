-- Person email for native Cognito login display/support.
-- Login still keys off Cognito sub stored in integrator_user_id.

ALTER TABLE end_users
  ADD COLUMN IF NOT EXISTS email VARCHAR(320);

CREATE UNIQUE INDEX IF NOT EXISTS uq_end_users_email
  ON end_users (email)
  WHERE email IS NOT NULL;
