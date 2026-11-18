import { query } from '../client.js';

export type OutboundEmailStatus = 'sending' | 'sent' | 'failed';

export type OutboundEmailSubject =
  | { purpose: 'workspace_invitation'; invitationId: string }
  | { purpose: 'trade_participant'; participantId: string };

export const outboundEmailsRepo = {
  /**
   * Claims the idempotency key. Returns the existing status when the key was
   * already used, so a sent email is not sent again. A failed row is claimed
   * again by at most one caller.
   */
  async begin(input: OutboundEmailSubject & {
    provider: string;
    idempotencyKey: string;
  }): Promise<{ id: string; claimed: boolean; status: OutboundEmailStatus }> {
    const inserted = await query<{ id: string }>(
      `INSERT INTO outbound_emails (purpose, invitation_id, participant_id, provider, idempotency_key, status)
       VALUES ($1, $2, $3, $4, $5, 'sending')
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        input.purpose,
        input.purpose === 'workspace_invitation' ? input.invitationId : null,
        input.purpose === 'trade_participant' ? input.participantId : null,
        input.provider,
        input.idempotencyKey,
      ],
    );
    if (inserted.rows[0]) {
      return { id: inserted.rows[0].id, claimed: true, status: 'sending' };
    }
    const reclaimed = await query<{ id: string }>(
      `UPDATE outbound_emails SET status = 'sending', updated_at = NOW()
       WHERE idempotency_key = $1 AND status = 'failed'
       RETURNING id`,
      [input.idempotencyKey],
    );
    if (reclaimed.rows[0]) {
      return { id: reclaimed.rows[0].id, claimed: true, status: 'sending' };
    }
    const existing = await query<{ id: string; status: OutboundEmailStatus }>(
      'SELECT id, status FROM outbound_emails WHERE idempotency_key = $1',
      [input.idempotencyKey],
    );
    const row = existing.rows[0];
    if (!row) throw new Error('Outbound email row disappeared after a key conflict');
    return { id: row.id, claimed: false, status: row.status };
  },

  async markSent(id: string, providerMessageId: string): Promise<void> {
    await query(
      `UPDATE outbound_emails
       SET status = 'sent', provider_message_id = $2, failure_reason = NULL, updated_at = NOW()
       WHERE id = $1`,
      [id, providerMessageId],
    );
  },

  async markFailed(id: string, reason: string): Promise<void> {
    await query(
      `UPDATE outbound_emails SET status = 'failed', failure_reason = $2, updated_at = NOW() WHERE id = $1`,
      [id, reason.slice(0, 500)],
    );
  },
};
