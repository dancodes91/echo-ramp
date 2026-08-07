/**
 * Wallet-step UX phases for STATUS #14 — mapped from Palisade SDK status +
 * user intent (create vs sign-in). Pure helpers so WalletScreen stays declarative.
 */

export type PalisadeConnectIntent = 'create' | 'connect';

export type WalletStepPhase =
  | 'unconfigured'
  | 'idle'
  | 'creating'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'disconnected';

export type WalletStepBadge = 'success' | 'pending' | 'error' | 'neutral';

export function deriveWalletStepPhase(input: {
  configured: boolean;
  status: string;
  intent: PalisadeConnectIntent | null;
}): WalletStepPhase {
  if (!input.configured || input.status === 'unconfigured') {
    return 'unconfigured';
  }
  switch (input.status) {
    case 'connecting':
      return input.intent === 'create' ? 'creating' : 'connecting';
    case 'connected':
    case 'submitting':
      return 'connected';
    case 'error':
      return 'error';
    case 'disconnected':
      return 'disconnected';
    case 'idle':
    default:
      return 'idle';
  }
}

export function walletStepLabel(phase: WalletStepPhase): string {
  switch (phase) {
    case 'unconfigured':
      return 'Manual entry';
    case 'idle':
      return 'Ready';
    case 'creating':
      return 'Creating wallet';
    case 'connecting':
      return 'Signing in';
    case 'connected':
      return 'Connected';
    case 'error':
      return 'Error';
    case 'disconnected':
      return 'Disconnected';
    default:
      return phase;
  }
}

export function walletStepBadge(phase: WalletStepPhase): WalletStepBadge {
  switch (phase) {
    case 'connected':
      return 'success';
    case 'creating':
    case 'connecting':
      return 'pending';
    case 'error':
      return 'error';
    case 'disconnected':
    case 'idle':
    case 'unconfigured':
    default:
      return 'neutral';
  }
}

export function walletStepHint(phase: WalletStepPhase): string {
  switch (phase) {
    case 'creating':
      return 'Complete create-wallet in the passkey window, then return here.';
    case 'connecting':
      return 'Complete sign-in in the passkey window, then return here.';
    case 'connected':
      return 'Confirm this address to register it for the session. Disconnect to use a different wallet.';
    case 'error':
      return 'Try again, or enter an XRPL address manually.';
    case 'disconnected':
      return 'Wallet disconnected. Create a new wallet or sign in again.';
    case 'idle':
      return 'Opens a secure window. Approve with your passkey — keys stay on your device.';
    case 'unconfigured':
      return 'Provide the XRPL wallet you control.';
    default:
      return '';
  }
}
