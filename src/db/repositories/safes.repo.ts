import type pg from 'pg';

import type {
  DeploymentStatus,
  ProposalKind,
  ProposalStatus,
  SafeKind,
  SafeTxData,
} from '../../domain/safe-escrow.js';
import { getPool, query } from '../client.js';

type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

export interface SafeSignatureRecord {
  signer: string;
  signature: string;
}

export interface SafeRecord {
  id: string;
  kind: SafeKind;
  accountId: string | null;
  tradeId: string | null;
  chain: string;
  saltNonce: string;
  predictedAddress: string;
  threshold: number;
  owners: string[];
  deploymentTxHash: string | null;
  deploymentStatus: DeploymentStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface SafeProposalRecord {
  id: string;
  safeId: string;
  kind: ProposalKind;
  chain: string;
  tokenAddress: string;
  tokenSymbol: string;
  displayCurrency: 'USD';
  recipient: string;
  amountBase: string;
  decimals: number;
  nonce: number;
  safeTxHash: string;
  executionTxHash: string | null;
  status: ProposalStatus;
  safeTx: SafeTxData;
  signatures: SafeSignatureRecord[];
  tradeId: string | null;
  termsVersionId: string | null;
  milestoneId: string | null;
  settlementAppliedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface SafeRow {
  id: string;
  kind: SafeKind;
  account_id: string | null;
  chain: string;
  salt_nonce: string;
  predicted_address: string;
  threshold: number;
  owners: unknown;
  deployment_tx_hash: string | null;
  deployment_status: DeploymentStatus;
  trade_id: string | null;
  created_at: Date;
  updated_at: Date;
}

interface ProposalRow {
  id: string;
  safe_id: string;
  kind: ProposalKind;
  chain: string;
  token_address: string;
  token_symbol: string;
  display_currency: string;
  recipient: string;
  amount_base: string;
  decimals: number;
  nonce: number;
  safe_tx_hash: string;
  execution_tx_hash: string | null;
  status: ProposalStatus;
  safe_tx: unknown;
  signatures: unknown;
  trade_id: string | null;
  terms_version_id: string | null;
  milestone_id: string | null;
  settlement_applied_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function jsonArray<T>(value: unknown, label: string): T[] {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!Array.isArray(parsed)) {
    throw new Error(`${label} is unreadable`);
  }
  return parsed as T[];
}

function jsonObject(value: unknown, label: string): SafeTxData {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`${label} is unreadable`);
  }
  return parsed as SafeTxData;
}

function mapSafe(row: SafeRow): SafeRecord {
  return {
    id: row.id,
    kind: row.kind,
    accountId: row.account_id,
    chain: row.chain,
    saltNonce: row.salt_nonce,
    predictedAddress: row.predicted_address,
    threshold: row.threshold,
    owners: jsonArray<string>(row.owners, 'Safe owners'),
    deploymentTxHash: row.deployment_tx_hash,
    deploymentStatus: row.deployment_status,
    tradeId: row.trade_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProposal(row: ProposalRow): SafeProposalRecord {
  return {
    id: row.id,
    safeId: row.safe_id,
    kind: row.kind,
    chain: row.chain,
    tokenAddress: row.token_address,
    tokenSymbol: row.token_symbol,
    displayCurrency: 'USD',
    recipient: row.recipient,
    amountBase: row.amount_base,
    decimals: row.decimals,
    nonce: row.nonce,
    safeTxHash: row.safe_tx_hash,
    executionTxHash: row.execution_tx_hash,
    status: row.status,
    safeTx: jsonObject(row.safe_tx, 'Safe transaction'),
    signatures: jsonArray<SafeSignatureRecord>(row.signatures, 'Safe signatures'),
    tradeId: row.trade_id,
    termsVersionId: row.terms_version_id,
    milestoneId: row.milestone_id,
    settlementAppliedAt: row.settlement_applied_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface InsertSafeInput {
  id: string;
  kind: SafeKind;
  accountId: string | null;
  chain: string;
  saltNonce: string;
  predictedAddress: string;
  threshold: number;
  owners: readonly string[];
}

export interface InsertProposalInput {
  safeId: string;
  kind: ProposalKind;
  chain: string;
  tokenAddress: string;
  tokenSymbol: string;
  recipient: string;
  amountBase: string;
  decimals: number;
  nonce: number;
  safeTxHash: string;
  safeTx: SafeTxData;
  tradeId?: string | null;
  termsVersionId?: string | null;
  milestoneId?: string | null;
}

export class SafesRepository {
  async insertSafe(input: InsertSafeInput): Promise<SafeRecord> {
    const result = await query<SafeRow>(
      `INSERT INTO safes (
         id, kind, account_id, chain, salt_nonce, predicted_address, threshold, owners, deployment_status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'predicted')
       RETURNING *`,
      [
        input.id,
        input.kind,
        input.accountId,
        input.chain,
        input.saltNonce,
        input.predictedAddress,
        input.threshold,
        JSON.stringify(input.owners),
      ],
    );
    return mapSafe(result.rows[0]);
  }

  async findById(id: string): Promise<SafeRecord | null> {
    const result = await query<SafeRow>('SELECT * FROM safes WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapSafe(result.rows[0]);
  }

  async findByAddress(chain: string, address: string): Promise<SafeRecord | null> {
    const result = await query<SafeRow>(
      'SELECT * FROM safes WHERE chain = $1 AND lower(predicted_address) = lower($2)',
      [chain, address],
    );
    return result.rowCount === 0 ? null : mapSafe(result.rows[0]);
  }

  async findTreasury(accountId: string): Promise<SafeRecord | null> {
    const result = await query<SafeRow>(
      `SELECT * FROM safes WHERE account_id = $1 AND kind = 'treasury'`,
      [accountId],
    );
    return result.rowCount === 0 ? null : mapSafe(result.rows[0]);
  }

  async listByAccount(accountId: string): Promise<SafeRecord[]> {
    const result = await query<SafeRow>(
      'SELECT * FROM safes WHERE account_id = $1 ORDER BY created_at ASC',
      [accountId],
    );
    return result.rows.map(mapSafe);
  }

  async updateDeployment(
    id: string,
    input: { status: DeploymentStatus; txHash: string | null },
  ): Promise<SafeRecord> {
    const result = await query<SafeRow>(
      `UPDATE safes
       SET deployment_status = $2, deployment_tx_hash = $3, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, input.status, input.txHash],
    );
    return mapSafe(result.rows[0]);
  }

  async insertProposal(input: InsertProposalInput, db: Queryable = getPool()): Promise<SafeProposalRecord> {
    const result = await db.query<ProposalRow>(
      `INSERT INTO safe_proposals (
         safe_id, kind, chain, token_address, token_symbol, recipient, amount_base, decimals,
         nonce, safe_tx_hash, status, safe_tx, signatures, trade_id, terms_version_id, milestone_id
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'proposed', $11::jsonb, '[]'::jsonb, $12, $13, $14
       )
       RETURNING *`,
      [
        input.safeId,
        input.kind,
        input.chain,
        input.tokenAddress,
        input.tokenSymbol,
        input.recipient,
        input.amountBase,
        input.decimals,
        input.nonce,
        input.safeTxHash,
        JSON.stringify(input.safeTx),
        input.tradeId ?? null,
        input.termsVersionId ?? null,
        input.milestoneId ?? null,
      ],
    );
    return mapProposal(result.rows[0]);
  }

  async findProposal(id: string): Promise<SafeProposalRecord | null> {
    const result = await query<ProposalRow>('SELECT * FROM safe_proposals WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapProposal(result.rows[0]);
  }

  async findProposalByHash(safeId: string, safeTxHash: string): Promise<SafeProposalRecord | null> {
    const result = await query<ProposalRow>(
      'SELECT * FROM safe_proposals WHERE safe_id = $1 AND lower(safe_tx_hash) = lower($2)',
      [safeId, safeTxHash],
    );
    return result.rowCount === 0 ? null : mapProposal(result.rows[0]);
  }

  async listProposals(safeId: string): Promise<SafeProposalRecord[]> {
    const result = await query<ProposalRow>(
      'SELECT * FROM safe_proposals WHERE safe_id = $1 ORDER BY created_at ASC',
      [safeId],
    );
    return result.rows.map(mapProposal);
  }

  async updateProposal(
    id: string,
    input: {
      status: ProposalStatus;
      signatures: readonly SafeSignatureRecord[];
      executionTxHash: string | null;
    },
  ): Promise<SafeProposalRecord> {
    const result = await query<ProposalRow>(
      `UPDATE safe_proposals
       SET status = $2, signatures = $3::jsonb, execution_tx_hash = $4, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, input.status, JSON.stringify(input.signatures), input.executionTxHash],
    );
    return mapProposal(result.rows[0]);
  }

  async listProposalsForTrade(tradeId: string, db: Queryable = getPool()): Promise<SafeProposalRecord[]> {
    const result = await db.query<ProposalRow>(
      'SELECT * FROM safe_proposals WHERE trade_id = $1 ORDER BY created_at ASC',
      [tradeId],
    );
    return result.rows.map(mapProposal);
  }

  async attachSafeToTrade(safeId: string, tradeId: string): Promise<void> {
    await query('UPDATE safes SET trade_id = $2, updated_at = NOW() WHERE id = $1 AND trade_id IS NULL', [safeId, tradeId]);
  }

  async invalidateOpenTradeProposals(tradeId: string, keepTermsVersionId: string | null): Promise<string[]> {
    const result = await query<{ id: string }>(
      `UPDATE safe_proposals
       SET status = 'invalidated', updated_at = NOW()
       WHERE trade_id = $1
         AND status IN ('proposed', 'signed', 'submitted')
         AND ($2::uuid IS NULL OR terms_version_id IS DISTINCT FROM $2::uuid)
       RETURNING id`,
      [tradeId, keepTermsVersionId],
    );
    return result.rows.map((row) => row.id);
  }

  async claimConfirmedSettlement(proposalId: string): Promise<boolean> {
    const result = await query(
      `UPDATE safe_proposals
       SET settlement_applied_at = NOW()
       WHERE id = $1 AND status = 'confirmed' AND settlement_applied_at IS NULL
       RETURNING id`,
      [proposalId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}

export const safesRepo = new SafesRepository();
