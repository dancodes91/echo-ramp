import type { ClientSession, WidgetStep } from '../types.js';

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

export function resolveStep(session: ClientSession): WidgetStep {
  if (session.state === 'completed') {
    return 'completed';
  }
  if (session.state === 'failed' || session.state === 'cancelled') {
    return 'failed';
  }

  if (session.direction === 'wallet_to_wallet') {
    if (session.required_actions.includes('wallet')) {
      return 'wallet';
    }
    if (session.required_actions.includes('transfer')) {
      return 'transfer';
    }
    if (session.wallets.length >= 2) {
      return 'transfer';
    }
    return 'wallet';
  }

  const actions = new Set(session.required_actions);

  if (actions.has('kyc')) {
    return 'kyc';
  }
  if (actions.has('submit_compliance_pack') || actions.has('provision_named_account')) {
    return 'compliance_wait';
  }
  if (actions.has('await_compliance_clearance')) {
    // Order compliance runs in parallel with user actions (deposit + confirm-send
    // for off-ramp), so prefer the order screen when an order exists.
    if (session.active_order && session.direction === 'off_ramp') {
      return 'order_off_ramp';
    }
    if (session.active_order && session.direction === 'on_ramp') {
      return 'order_on_ramp';
    }
    return 'compliance_wait';
  }
  if (actions.has('bank_link')) {
    return 'bank_link';
  }
  if (actions.has('wallet')) {
    return 'wallet';
  }
  if (actions.has('quote')) {
    return 'quote';
  }
  if (actions.has('order')) {
    if (session.direction === 'on_ramp') {
      return 'order_on_ramp';
    }
    return 'order_off_ramp';
  }

  if (session.direction === 'on_ramp' && ['funding_pending', 'settling', 'funded', 'screening', 'converting', 'converted'].includes(session.state)) {
    return 'order_on_ramp';
  }
  if (session.direction === 'off_ramp' && ['funding_pending', 'settling', 'funded', 'screening', 'converting', 'converted'].includes(session.state)) {
    return 'order_off_ramp';
  }

  if (TERMINAL.has(session.state)) {
    return session.state === 'completed' ? 'completed' : 'failed';
  }

  return 'compliance_wait';
}

export function stepLabel(step: WidgetStep): string {
  switch (step) {
    case 'kyc':
      return 'Identity verification';
    case 'compliance_wait':
      return 'Compliance review';
    case 'bank_link':
      return 'Link bank account';
    case 'wallet':
      return 'Wallet';
    case 'quote':
      return 'Quote';
    case 'order_off_ramp':
      return 'Off-ramp settlement';
    case 'order_on_ramp':
      return 'On-ramp settlement';
    case 'transfer':
      return 'Transfer';
    case 'completed':
      return 'Complete';
    case 'failed':
      return 'Failed';
    default:
      return 'Loading';
  }
}
