export const QUEUE_NAMES = {
  WEBHOOK_DELIVERY: 'webhook-delivery',
  BCB_DEPOSIT: 'bcb-deposit',
  ORDER_STATUS: 'order-status',
  INBOUND_SUMSUB: 'inbound-sumsub',
  INBOUND_PRIVY: 'inbound-privy',
  INBOUND_HONEYCOIN: 'inbound-honeycoin',
  INBOUND_AVENIA: 'inbound-avenia',
  INBOUND_ONMETA: 'inbound-onmeta',
  INBOUND_BANK: 'inbound-bank-aggregator',
  INBOUND_LYDIAM: 'inbound-lydiam',
  TRANSFER_CONFIRM: 'transfer-confirm',
  EVM_CONFIRM: 'evm-confirm',
  PRIVY_ACTION_POLL: 'privy-action-poll',
  RAIL_ORDER_POLL: 'rail-order-poll',
  RAIL_RECONCILE: 'rail-reconcile',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export interface WebhookDeliveryJob {
  deliveryId: string;
}

export interface InboxJob {
  inboxId: string;
}

export interface BcbDepositJob {
  inboxId: string;
}

export interface OrderStatusJob {
  providerOrderId: string;
  /** 1-based poll attempt; used for delayed re-queue while compliance is pending. */
  attempt?: number;
}

export interface TransferConfirmJob {
  transferId: string;
  txHash: string;
}

export interface EvmConfirmJob {
  chainTransactionId: string;
  attempt?: number;
}

export interface PrivyActionPollJob {
  walletActionId: string;
  attempt?: number;
}

export interface RailOrderPollJob {
  railOrderId: string;
  attempt?: number;
}

export interface RailReconcileJob {
  triggeredBy: 'schedule' | 'admin';
}

export type QueueJobPayload =
  | WebhookDeliveryJob
  | InboxJob
  | BcbDepositJob
  | OrderStatusJob
  | TransferConfirmJob
  | EvmConfirmJob
  | PrivyActionPollJob
  | RailOrderPollJob
  | RailReconcileJob;
