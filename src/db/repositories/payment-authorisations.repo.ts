import {
  BankLinkProvider,
  PaymentAuthorisation,
  PaymentAuthorisationStatus,
} from '../../types/index.js';
import { query } from '../client.js';
import type { QueryResultRow } from 'pg';

function mapPaymentAuthorisation(row: QueryResultRow): PaymentAuthorisation {
  return {
    id: row.id,
    orderId: row.order_id,
    userId: row.user_id,
    bankLinkId: row.bank_link_id,
    provider: row.provider,
    paymentIntentId: row.payment_intent_id,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    authorisedAt: row.authorised_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class PaymentAuthorisationsRepository {
  async create(input: {
    orderId: string;
    userId: string;
    bankLinkId: string;
    provider: BankLinkProvider;
    paymentIntentId: string;
    amount: string;
    currency: string;
    status?: PaymentAuthorisationStatus;
  }): Promise<PaymentAuthorisation> {
    const result = await query(
      `INSERT INTO user_payment_authorisations (
         order_id, user_id, bank_link_id, provider,
         payment_intent_id, amount, currency, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        input.orderId,
        input.userId,
        input.bankLinkId,
        input.provider,
        input.paymentIntentId,
        input.amount,
        input.currency,
        input.status ?? PaymentAuthorisationStatus.Initiated,
      ],
    );
    return mapPaymentAuthorisation(result.rows[0]);
  }

  async findByOrderId(orderId: string): Promise<PaymentAuthorisation | null> {
    const result = await query(
      `SELECT * FROM user_payment_authorisations WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [orderId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapPaymentAuthorisation(result.rows[0]);
  }

  async findByPaymentIntentId(paymentIntentId: string): Promise<PaymentAuthorisation | null> {
    const result = await query(
      `SELECT * FROM user_payment_authorisations WHERE payment_intent_id = $1 LIMIT 1`,
      [paymentIntentId],
    );
    if (result.rowCount === 0) {
      return null;
    }
    return mapPaymentAuthorisation(result.rows[0]);
  }

  async updateStatus(
    id: string,
    status: PaymentAuthorisationStatus,
  ): Promise<PaymentAuthorisation> {
    const isCompleted = status === 'completed';
    const result = await query(
      `UPDATE user_payment_authorisations
       SET status = $2,
           authorised_at = CASE WHEN $3 THEN NOW() ELSE authorised_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, status, isCompleted],
    );
    if (result.rowCount === 0) {
      throw new Error(`Payment authorisation not found: ${id}`);
    }
    return mapPaymentAuthorisation(result.rows[0]);
  }
}

export const paymentAuthorisationsRepo = new PaymentAuthorisationsRepository();
