import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import type { PreparedSafeTransaction } from '../../adapters/safe/safe.provider.js';
import type { SafeProposalRecord, SafeRecord } from '../../db/repositories/safes.repo.js';
import { executionPosture } from '../../domain/safe-escrow.js';
import { AppError, UnauthorizedError } from '../../errors/app.error.js';
import { requireChain } from '../../lib/chains.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validate.js';
import { accountIdParamsSchema } from '../../schemas/accounts.schema.js';
import {
  accountSafeParamsSchema,
  createSafeSchema,
  deploymentHashSchema,
  executionHashSchema,
  invalidateProposalSchema,
  ownerExecutionSchema,
  ownerProofSchema,
  ownerProposalSchema,
  ownerSignatureSchema,
  proposalParamsSchema,
  reconcileProposalSchema,
  safeIdParamsSchema,
  safeProposalSchema,
  safeSignatureSchema,
  viewChallengeQuerySchema,
} from '../../schemas/safes.schema.js';
import { safeService } from '../../services/safe.service.js';

const PLAIN_SAFE_LIMIT =
  'A plain Safe can still pay any recipient or change its owners when enough owners sign. Destination checks and invalidation apply in Rheza. Invalidating a proposal does not cancel it on chain.';

function principal(request: FastifyRequest) {
  if (!request.principal) {
    throw new UnauthorizedError();
  }
  return request.principal;
}

function idempotencyKey(request: FastifyRequest): string {
  const header = request.headers['idempotency-key'];
  const key = Array.isArray(header) ? header[0] : header;
  if (!key) {
    throw new AppError('missing_idempotency_key', 'Idempotency-Key header is required', 400);
  }
  return key;
}

function proposalView(proposal: SafeProposalRecord) {
  const posture = executionPosture(proposal.status);
  const chain = requireChain(proposal.chain);
  return {
    id: proposal.id,
    kind: proposal.kind,
    status: proposal.status,
    display_currency: proposal.displayCurrency,
    asset: proposal.tokenSymbol,
    token_contract: proposal.tokenAddress,
    chain: proposal.chain,
    chain_name: chain.name,
    chain_id: chain.evmChainId,
    recipient: proposal.recipient,
    amount_base: proposal.amountBase,
    decimals: proposal.decimals,
    nonce: proposal.nonce,
    safe_tx_hash: proposal.safeTxHash,
    execution_tx_hash: proposal.executionTxHash,
    signatures: proposal.signatures.map((entry) => ({
      signer: entry.signer,
      signature: entry.signature,
    })),
    safe_tx: proposal.safeTx,
    rheza_will_execute: posture.rhezaWillExecute,
    executable_on_chain: posture.executableOnChain,
    notice: posture.notice,
  };
}

function safeView(safe: SafeRecord, proposals: SafeProposalRecord[]) {
  const chain = requireChain(safe.chain);
  return {
    id: safe.id,
    kind: safe.kind,
    account_id: safe.accountId,
    chain: safe.chain,
    chain_name: chain.name,
    chain_id: chain.evmChainId,
    address: safe.predictedAddress,
    deployment_status: safe.deploymentStatus,
    deployment_tx_hash: safe.deploymentTxHash,
    owners: safe.owners,
    threshold: safe.threshold,
    deployed: safe.deploymentStatus === 'deployed',
    proposals: proposals.map(proposalView),
    limitation: PLAIN_SAFE_LIMIT,
  };
}

function deploymentView(call: { to: string; data: string; value: string; chainId: number } | null) {
  if (!call) {
    return null;
  }
  return {
    to: call.to,
    data: call.data,
    value: call.value,
    chain_id: call.chainId,
  };
}

function typedDataView(prepared: PreparedSafeTransaction) {
  return {
    safe_tx_hash: prepared.safeTxHash,
    typed_data: prepared.typedData,
  };
}

export const clientSafeRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/accounts/:accountId/safes', async (request) => {
    const actor = principal(request);
    const params = parseParams(accountIdParamsSchema, request.params);
    const safes = await safeService.listSafes(actor.userId, params.accountId);
    const views = [];
    for (const safe of safes) {
      views.push(safeView(safe, await safeService.proposalsFor(safe.id)));
    }
    return {
      safes: views,
      limitation: PLAIN_SAFE_LIMIT,
      organization_wallet:
        'The Privy organization wallet is a separate control on the business account. It is not this Safe.',
    };
  });

  app.post('/accounts/:accountId/safes', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(createSafeSchema, request.body);
    const created = await safeService.createSafe({
      userId: actor.userId,
      accountId: params.accountId,
      kind: body.kind,
      owners: body.owners,
      threshold: body.threshold,
    });
    return {
      safe: safeView(created.safe, await safeService.proposalsFor(created.safe.id)),
      deployment: deploymentView(created.deployment),
    };
  });

  app.get('/accounts/:accountId/safes/:safeId', async (request) => {
    const actor = principal(request);
    const params = parseParams(accountSafeParamsSchema, request.params);
    const safe = await safeService.getSafe(actor.userId, params.accountId, params.safeId);
    return { safe: safeView(safe, await safeService.proposalsFor(safe.id)) };
  });

  app.post('/accounts/:accountId/safes/:safeId/deployment', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(accountSafeParamsSchema, request.params);
    const body = parseBody(deploymentHashSchema, request.body);
    const recorded = await safeService.recordDeployment({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      txHash: body.tx_hash,
    });
    return {
      safe: safeView(recorded.safe, await safeService.proposalsFor(recorded.safe.id)),
      deployment: deploymentView(recorded.deployment),
    };
  });

  app.post('/accounts/:accountId/safes/:safeId/proposals', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(accountSafeParamsSchema, request.params);
    const body = parseBody(safeProposalSchema, request.body);
    const proposal = await safeService.createProposal({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      draft: {
        kind: body.kind,
        recipient: 'recipient' in body ? body.recipient : undefined,
        amountCents: 'amount_cents' in body ? body.amount_cents : undefined,
        exporterTreasury: 'exporter_treasury' in body ? body.exporter_treasury : undefined,
        importerTreasury: 'importer_treasury' in body ? body.importer_treasury : undefined,
      },
    });
    const typed = await safeService.proposalTypedData({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      proposalId: proposal.id,
    });
    return { proposal: proposalView(proposal), ...typedDataView(typed) };
  });

  app.post('/accounts/:accountId/safes/:safeId/proposals/:proposalId/typed-data', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(proposalParamsSchema, request.params);
    const prepared = await safeService.proposalTypedData({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      proposalId: params.proposalId,
    });
    return typedDataView(prepared);
  });

  app.post('/accounts/:accountId/safes/:safeId/proposals/:proposalId/signatures', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(proposalParamsSchema, request.params);
    const body = parseBody(safeSignatureSchema, request.body);
    const proposal = await safeService.addSignature({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      proposalId: params.proposalId,
      signature: body.signature,
      publish: body.publish === true,
    });
    return { proposal: proposalView(proposal) };
  });

  app.post('/accounts/:accountId/safes/:safeId/proposals/:proposalId/execution-call', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(proposalParamsSchema, request.params);
    const call = await safeService.executionCall({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      proposalId: params.proposalId,
    });
    return { execution: deploymentView(call) };
  });

  app.post('/accounts/:accountId/safes/:safeId/proposals/:proposalId/execution', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(proposalParamsSchema, request.params);
    const body = parseBody(executionHashSchema, request.body);
    const recorded = await safeService.recordExecution({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      proposalId: params.proposalId,
      txHash: body.tx_hash,
    });
    return {
      proposal: proposalView(recorded.proposal),
      settles_trade: recorded.reconciliation.settlesTrade,
      reason: recorded.reconciliation.reason,
    };
  });

  app.post('/accounts/:accountId/safes/:safeId/proposals/:proposalId/reconcile', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(proposalParamsSchema, request.params);
    const body = parseBody(reconcileProposalSchema, request.body ?? {});
    const recorded = await safeService.reconcile({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      proposalId: params.proposalId,
      txHash: body.tx_hash,
    });
    return {
      proposal: proposalView(recorded.proposal),
      settles_trade: recorded.reconciliation.settlesTrade,
      reason: recorded.reconciliation.reason,
    };
  });

  app.post('/accounts/:accountId/safes/:safeId/proposals/:proposalId/invalidate', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(proposalParamsSchema, request.params);
    parseBody(invalidateProposalSchema, request.body);
    const recorded = await safeService.invalidate({
      userId: actor.userId,
      accountId: params.accountId,
      safeId: params.safeId,
      proposalId: params.proposalId,
      settlement: 'funded',
    });
    return {
      proposal: proposalView(recorded.proposal),
      settlement: recorded.settlement,
      settlement_changed: recorded.settlement !== 'funded',
    };
  });

  app.get('/safes/:safeId/view-challenge', async (request) => {
    principal(request);
    const params = parseParams(safeIdParamsSchema, request.params);
    const query = parseQuery(viewChallengeQuerySchema, request.query);
    return safeService.issueViewChallenge(params.safeId, query.address);
  });

  app.post('/safes/:safeId/owner-view', async (request) => {
    idempotencyKey(request);
    principal(request);
    const params = parseParams(safeIdParamsSchema, request.params);
    const body = parseBody(ownerProofSchema, request.body);
    const safe = await safeService.proveOwner({
      safeId: params.safeId,
      address: body.address,
      challenge: body.challenge,
      viewSignature: body.view_signature,
    });
    return { safe: safeView(safe, await safeService.proposalsFor(safe.id)) };
  });

  app.post('/safes/:safeId/owner-typed-data', async (request) => {
    idempotencyKey(request);
    principal(request);
    const params = parseParams(safeIdParamsSchema, request.params);
    const body = parseBody(ownerProposalSchema, request.body);
    const prepared = await safeService.proveAndTypedData({
      safeId: params.safeId,
      address: body.address,
      challenge: body.challenge,
      viewSignature: body.view_signature,
      proposalId: body.proposal_id,
    });
    return typedDataView(prepared);
  });

  app.post('/safes/:safeId/owner-signatures', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(safeIdParamsSchema, request.params);
    const body = parseBody(ownerSignatureSchema, request.body);
    const proposal = await safeService.proveAndSign({
      safeId: params.safeId,
      address: body.address,
      challenge: body.challenge,
      viewSignature: body.view_signature,
      proposalId: body.proposal_id,
      safeSignature: body.safe_signature,
      publish: body.publish === true,
      userId: actor.userId,
    });
    return { proposal: proposalView(proposal) };
  });

  app.post('/safes/:safeId/owner-execution-call', async (request) => {
    idempotencyKey(request);
    principal(request);
    const params = parseParams(safeIdParamsSchema, request.params);
    const body = parseBody(ownerProposalSchema, request.body);
    const call = await safeService.proveAndExecutionCall({
      safeId: params.safeId,
      address: body.address,
      challenge: body.challenge,
      viewSignature: body.view_signature,
      proposalId: body.proposal_id,
    });
    return { execution: deploymentView(call) };
  });

  app.post('/safes/:safeId/owner-execution', async (request) => {
    idempotencyKey(request);
    const actor = principal(request);
    const params = parseParams(safeIdParamsSchema, request.params);
    const body = parseBody(ownerExecutionSchema, request.body);
    const recorded = await safeService.proveAndRecordExecution({
      safeId: params.safeId,
      address: body.address,
      challenge: body.challenge,
      viewSignature: body.view_signature,
      proposalId: body.proposal_id,
      txHash: body.tx_hash,
      userId: actor.userId,
    });
    return {
      proposal: proposalView(recorded.proposal),
      settles_trade: recorded.reconciliation.settlesTrade,
      reason: recorded.reconciliation.reason,
    };
  });
};
