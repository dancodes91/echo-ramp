import type { DebugSnapshot, SessionDirection, SimAction } from './types';

export const SIM_ACTIONS_BY_DIRECTION: Record<SessionDirection, SimAction[]> = {
  off_ramp: [
    'kyc-approved',
    'pack-approved',
    'compliance-cleared',
    'fiat-deposit',
    'payout-completed',
  ],
  on_ramp: [
    'kyc-approved',
    'pack-approved',
    'funding-completed',
    'compliance-cleared',
    'crypto-sent',
  ],
  wallet_to_wallet: ['xrpl-broadcast'],
};

export const SIM_ACTION_LABELS: Record<SimAction, string> = {
  'kyc-approved': 'Approve KYC (Sumsub)',
  'pack-approved': 'Approve compliance pack (Lydiam)',
  'compliance-cleared': 'Clear compliance (Lydiam)',
  'fiat-deposit': 'Fiat deposit (BCB)',
  'payout-completed': 'Payout completed (Plaid)',
  'funding-completed': 'Funding completed',
  'crypto-sent': 'Crypto sent (Lydiam)',
  'xrpl-broadcast': 'Broadcast XRPL tx (simulated)',
};

function sub(debug: DebugSnapshot | null): Record<string, unknown> {
  return (debug?.session?.sub_status ?? {}) as Record<string, unknown>;
}

export function actionEnabled(action: SimAction, debug: DebugSnapshot | null): boolean {
  if (!debug?.session) return false;
  const {
    session,
    order,
    payment_authorisation: pay,
    named_account: named,
    kyc,
    compliance_submission: submission,
    transfer,
  } = debug;
  const stateName = session.state;
  const ss = sub(debug);

  if (['completed', 'failed', 'cancelled'].includes(stateName)) {
    return false;
  }

  switch (action) {
    case 'kyc-approved':
      return stateName === 'kyc_pending' || (!kyc && session.direction !== 'wallet_to_wallet');
    case 'pack-approved':
      return (
        stateName === 'onboarding' &&
        ss.compliance_handoff === 'pending' &&
        Boolean(submission?.external_ref) &&
        submission?.status !== 'approved'
      );
    case 'fiat-deposit':
      return (
        session.direction === 'off_ramp' &&
        Boolean(named?.account_identifier) &&
        Boolean(order?.tx_hash) &&
        order?.compliance_status === 'cleared' &&
        ['submitted', 'compliance_pending'].includes(order?.status ?? '') &&
        session.state !== 'settling'
      );
    case 'funding-completed':
      return (
        session.direction === 'on_ramp' &&
        Boolean(named?.account_identifier) &&
        Boolean(pay?.payment_intent_id) &&
        order?.status === 'pending_submission'
      );
    case 'compliance-cleared':
      return (
        Boolean(order?.provider_order_id) &&
        order?.compliance_status !== 'cleared' &&
        (session.direction !== 'off_ramp' || Boolean(order?.tx_hash))
      );
    case 'crypto-sent':
      return (
        session.direction === 'on_ramp' &&
        Boolean(order?.provider_order_id) &&
        order?.compliance_status === 'cleared' &&
        !['filled', 'settled'].includes(order?.status ?? '')
      );
    case 'payout-completed':
      return (
        session.direction === 'off_ramp' &&
        Boolean(pay?.payment_intent_id) &&
        pay?.status !== 'completed'
      );
    case 'xrpl-broadcast':
      return (
        session.direction === 'wallet_to_wallet' &&
        transfer?.status === 'submitted' &&
        !transfer?.tx_hash
      );
    default:
      return false;
  }
}

export function nextStepHint(
  debug: DebugSnapshot | null,
  opts: {
    lastBroadcastHash: string | null;
    lastBroadcastTransferId: string | null;
  } = { lastBroadcastHash: null, lastBroadcastTransferId: null },
): string {
  if (!debug?.session) return 'Create a session to begin.';
  const { session, order, payment_authorisation: pay, transfer, wallets } = debug;
  const s = session.state;
  const actions = new Set(session.required_actions ?? []);
  const ss = sub(debug);

  if (s === 'completed') return 'Flow complete.';
  if (s === 'failed' || s === 'cancelled') return `Session ${s}.`;

  if (session.direction === 'wallet_to_wallet') {
    if ((wallets || []).length < 2) {
      return 'Next: in the widget — register two XRPL wallets (source and destination).';
    }
    if (!transfer) return 'Next: in the widget — enter an amount and “Start transfer”.';
    const broadcastForThisTransfer =
      opts.lastBroadcastHash && opts.lastBroadcastTransferId === transfer.id;
    if (transfer.status === 'submitted' && !broadcastForThisTransfer) {
      return 'Next: click “Broadcast XRPL tx (simulated)” — it plays the role of your wallet signing on XRPL.';
    }
    if (transfer.status === 'submitted' && broadcastForThisTransfer) {
      return `Next: in the widget — paste this tx hash and “Confirm on-chain send”: ${opts.lastBroadcastHash}`;
    }
    if (transfer.status === 'failed') {
      return 'Verification failed (wrong tx hash) — in the widget click “Start a new transfer”, then broadcast again.';
    }
    return 'Transfer confirmed — waiting for the session to settle.';
  }

  if (s === 'kyc_pending' || actions.has('kyc')) return 'Next: click “Approve KYC (Sumsub)”.';
  if (s === 'onboarding' && ss.compliance_handoff === 'pending') {
    return 'Next: click “Approve compliance pack (Lydiam)”.';
  }
  if (
    s === 'onboarding' &&
    (ss.named_account === 'pending' ||
      ss.compliance_handoff === 'ok' ||
      actions.has('provision_named_account'))
  ) {
    return 'Provisioning named account — this should advance automatically.';
  }
  if (s === 'onboarding' && (ss.bank_link === 'required' || actions.has('bank_link'))) {
    return 'Next: in the widget — click “Connect bank”.';
  }
  if (s === 'onboarding' && (ss.wallet === 'required' || actions.has('wallet'))) {
    return 'Next: in the widget — add your XRPL wallet (address starting with r).';
  }

  if (session.direction === 'off_ramp') {
    if (!order) return 'Next: in the widget — get a quote, then “Accept quote & create order”.';
    if (!order.tx_hash) {
      return 'Next: in the widget — paste a dummy tx hash (≥8 chars) and “Confirm send”.';
    }
    if (order.compliance_status !== 'cleared') return 'Next: click “Clear compliance (Lydiam)”.';
    if (s !== 'settling') return 'Next: click “Fiat deposit (BCB)”.';
    if (!pay) {
      return 'Next: in the widget — “Connect bank for payout”, then “Start bank payout”.';
    }
    if (pay.status !== 'completed') return 'Next: click “Payout completed (Plaid)”.';
    return 'Payout completed — waiting for the session to settle.';
  }

  if (!order) return 'Next: in the widget — get a quote, then “Accept quote & authorise payment”.';
  if (order.status === 'pending_submission') {
    if (!pay || pay.status !== 'completed') {
      return 'Next: in the widget — open Plaid payment auth, then click “Funding completed”.';
    }
    return 'Next: click “Funding completed” (completes auth + BCB deposit).';
  }
  if (order.compliance_status !== 'cleared') return 'Next: click “Clear compliance (Lydiam)”.';
  return 'Next: click “Crypto sent (Lydiam)”.';
}
