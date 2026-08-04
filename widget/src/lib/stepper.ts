import type { ClientSession, WidgetStep } from '../types.js';
import type { StepperItem } from '../components/ui.js';

const OFF_RAMP_STEPS: StepperItem[] = [
  { id: 'kyc', label: 'Verify' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'quote', label: 'Quote' },
  { id: 'order_off_ramp', label: 'Deposit' },
  { id: 'payout', label: 'Payout' },
  { id: 'completed', label: 'Done' },
];

const ON_RAMP_STEPS: StepperItem[] = [
  { id: 'kyc', label: 'Verify' },
  { id: 'bank_link', label: 'Bank' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'quote', label: 'Quote' },
  { id: 'order_on_ramp', label: 'Fund' },
  { id: 'completed', label: 'Done' },
];

const W2W_STEPS: StepperItem[] = [
  { id: 'wallet', label: 'Wallets' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'completed', label: 'Done' },
];

export function stepperForSession(session: ClientSession): StepperItem[] {
  if (session.direction === 'on_ramp') {
    return ON_RAMP_STEPS;
  }
  if (session.direction === 'wallet_to_wallet') {
    return W2W_STEPS;
  }
  return OFF_RAMP_STEPS;
}

/** Map the live widget step onto a stepper id for corridor-specific timelines. */
export function stepperCurrentId(session: ClientSession, step: WidgetStep): string {
  if (step === 'completed' || step === 'failed' || step === 'error') {
    return step === 'completed' ? 'completed' : stepperForSession(session)[0]?.id ?? 'kyc';
  }

  if (step === 'compliance_wait') {
    return session.direction === 'wallet_to_wallet' ? 'wallet' : 'kyc';
  }

  if (step === 'order_off_ramp') {
    // After order is filled, highlight payout; otherwise deposit.
    if (session.state === 'settling' || session.state === 'settled' || session.active_order?.status === 'filled') {
      return 'payout';
    }
    return 'order_off_ramp';
  }

  if (step === 'loading') {
    return stepperForSession(session)[0]?.id ?? 'kyc';
  }

  return step;
}
