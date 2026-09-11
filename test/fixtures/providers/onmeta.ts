/** OnMeta mapper / webhook fixtures. No live HTTP. */
export const onmetaSuccessOrder = {
  orderId: 'om_ok',
  status: 'completed',
  txnHash: '0xcompleted',
};

export const onmetaRejectedOrder = {
  orderId: 'om_rej',
  status: 'fiatFailed',
  reason: 'bank_rejected',
};

export const onmetaInvalidWebhook = {
  unexpected: true,
};

export const onmetaPartialFiatPending = {
  orderId: 'om_partial',
  status: 'fiatPending',
};

export const onmetaTimeoutError = {
  retryable: true,
  statusCode: 0,
  code: 'network_error',
};

export const onmetaOutageError = {
  retryable: true,
  statusCode: 503,
};
