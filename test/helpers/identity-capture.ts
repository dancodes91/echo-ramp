import { getPool } from '../../src/db/client.js';

/**
 * Marks Rheza's provider-neutral personal verification as approved for an
 * integration fixture. Rail approval remains separate and must be established
 * by each test through its provider flow.
 */
export async function approveTestIdentityCapture(userId: string): Promise<void> {
  await getPool().query(
    `INSERT INTO identity_capture_records (
       subject_type,
       user_id,
       provider,
       provider_subject_id,
       provider_external_user_id,
       status,
       metadata
     )
     VALUES (
       'individual',
       $1::uuid,
       'sumsub',
       $2,
       ($1::uuid)::text,
       'approved',
       $3::jsonb
     )
     ON CONFLICT (provider, user_id) WHERE subject_type = 'individual'
     DO UPDATE SET status = 'approved', updated_at = NOW()`,
    [
      userId,
      `test_sumsub_${userId}`,
      JSON.stringify({ test_fixture: true }),
    ],
  );
}
