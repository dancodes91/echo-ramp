/** Avenia mapper / webhook fixtures. No live HTTP. */
export const aveniaSuccessTicket = {
  event: {
    id: 'evt_paid',
    accountId: 'sub_1',
    subscription: 'TICKET',
    data: {
      ticket: { id: 'avt_ok', status: 'PAID', externalId: 'echo_1' },
    },
  },
};

export const aveniaRejectedTicket = {
  event: {
    id: 'evt_failed',
    accountId: 'sub_1',
    subscription: 'TICKET',
    data: {
      ticket: { id: 'avt_rej', status: 'FAILED', externalId: 'echo_2' },
    },
  },
};

export const aveniaInvalidWebhook = {
  hello: 'not-an-avenia-envelope',
};

export const aveniaPartialFailed = {
  event: {
    id: 'evt_partial',
    accountId: 'sub_1',
    subscription: 'TICKET',
    data: {
      ticket: { id: 'avt_partial', status: 'PARTIAL-FAILED', externalId: 'echo_3' },
    },
  },
};

export const aveniaTimeoutError = {
  retryable: true,
  statusCode: 0,
  code: 'network_error',
};

export const aveniaOutageError = {
  retryable: true,
  statusCode: 502,
};
