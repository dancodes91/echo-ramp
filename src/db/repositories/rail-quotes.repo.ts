import type { Money, Rate } from '../../domain/money.js';
import { toBaseUnitsString } from '../../domain/money.js';
import {
  MovementDirection,
  RailQuote,
  RailQuoteStatus,
  type RailFeeComponent,
} from '../../types/index.js';
import { query } from '../client.js';
import { mapRailQuote } from '../mappers.js';

export class RailQuotesRepository {
  async findById(id: string): Promise<RailQuote | null> {
    const result = await query('SELECT * FROM rail_quotes WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapRailQuote(result.rows[0]);
  }

  async create(input: {
    accountId: string;
    userId: string;
    provider: string;
    direction: MovementDirection;
    corridor: string;
    fiat: Money;
    crypto: Money;
    rate: Rate;
    feeTotal: Money;
    feeBreakdown?: RailFeeComponent[];
    asset: string;
    chain: string;
    providerQuoteRef?: string | null;
    providerSnapshot?: Record<string, unknown>;
    status?: RailQuoteStatus;
    expiresAt: Date;
  }): Promise<RailQuote> {
    const result = await query(
      `INSERT INTO rail_quotes (
         account_id, user_id, provider, direction, corridor,
         fiat_currency, fiat_amount, fiat_decimals,
         asset, chain, crypto_amount, crypto_decimals,
         rate_numerator, rate_denominator,
         fee_total, fee_asset, fee_decimals, fee_breakdown,
         provider_quote_ref, provider_snapshot, status, expires_at
       )
       VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8,
         $9, $10, $11, $12,
         $13, $14,
         $15, $16, $17, $18::jsonb,
         $19, $20::jsonb, $21, $22
       )
       RETURNING *`,
      [
        input.accountId,
        input.userId,
        input.provider,
        input.direction,
        input.corridor,
        input.fiat.asset,
        toBaseUnitsString(input.fiat),
        input.fiat.decimals,
        input.asset,
        input.chain,
        toBaseUnitsString(input.crypto),
        input.crypto.decimals,
        input.rate.numerator.toString(),
        input.rate.denominator.toString(),
        toBaseUnitsString(input.feeTotal),
        input.feeTotal.asset,
        input.feeTotal.decimals,
        JSON.stringify(
          (input.feeBreakdown ?? []).map((fee) => ({
            kind: fee.kind,
            amount: toBaseUnitsString(fee.amount),
          })),
        ),
        input.providerQuoteRef ?? null,
        JSON.stringify(input.providerSnapshot ?? {}),
        input.status ?? RailQuoteStatus.Active,
        input.expiresAt,
      ],
    );
    return mapRailQuote(result.rows[0]);
  }

  async markAccepted(id: string): Promise<RailQuote> {
    const result = await query(
      `UPDATE rail_quotes
       SET status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, RailQuoteStatus.Accepted],
    );
    return mapRailQuote(result.rows[0]);
  }

  async markExpired(id: string): Promise<RailQuote> {
    const result = await query(
      `UPDATE rail_quotes
       SET status = $2, updated_at = NOW()
       WHERE id = $1 AND status = $3
       RETURNING *`,
      [id, RailQuoteStatus.Expired, RailQuoteStatus.Active],
    );
    return result.rowCount === 0 ? (await this.findById(id))! : mapRailQuote(result.rows[0]);
  }
}

export const railQuotesRepo = new RailQuotesRepository();
