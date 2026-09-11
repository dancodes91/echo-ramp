/** Honeycoin mapper / webhook fixtures. No live HTTP. */
export const honeycoinSuccessOnramp = {
  event: 'onramp_updated',
  data: {
    transactionId: 'hc_ok',
    status: 'successful',
    type: 'onramp',
    externalReference: 'echo_1',
    txId: '0xabc',
  },
};

export const honeycoinRejectedOfframp = {
  event: 'transaction_updated',
  data: {
    transactionId: 'hc_rej',
    status: 'failed',
    type: 'offramp',
    failureReason: 'insufficient_funds',
  },
};

export const honeycoinInvalidWebhook = {
  event: 'onramp_updated',
  data: {},
};

export const honeycoinPartialRefundPending = {
  event: 'transaction_updated',
  data: {
    transactionId: 'hc_refund_pending',
    status: 'failed',
    type: 'offramp',
    refundTransactionHash: null,
  },
};

export const honeycoinPartialRefundSettled = {
  event: 'transaction_updated',
  data: {
    transactionId: 'hc_refund_done',
    status: 'failed',
    type: 'offramp',
    refundTransactionHash: '0xrefundhash',
  },
};

export const honeycoinTimeoutError = {
  retryable: true,
  statusCode: 0,
  code: 'network_error',
};

export const honeycoinOutageError = {
  retryable: true,
  statusCode: 503,
};
