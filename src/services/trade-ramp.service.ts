import { tradeRampRepo, type TradeRampRecord } from '../db/repositories/trade-ramp.repo.js';
import { TRADE_RAMP_CAPABILITIES } from '../domain/trade-ramp.js';

/**
 * Records a USD amount for the N3XT ramp. This service does not call N3XT and
 * does not create a programmable payment. The trade Safe remains the escrow.
 */
export const tradeRampService = {
  capabilities() {
    return TRADE_RAMP_CAPABILITIES;
  },

  async record(input: { tradeId: string; userId: string; usdCents: string }): Promise<TradeRampRecord> {
    return tradeRampRepo.insert(input);
  },

  async list(tradeId: string): Promise<TradeRampRecord[]> {
    return tradeRampRepo.list(tradeId);
  },
};
