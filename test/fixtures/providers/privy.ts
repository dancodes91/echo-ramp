/** Privy webhook fixtures. No live HTTP. */
export const privySuccessKycBody = '{"type":"user.kyc.updated","user_id":"did:privy:abc"}';

export const privyInvalidBody = '{"not":"a-privy-event"}';

export const privyWebhookSecret = 'whsec_dGVzdC1wcml2eS13ZWJob29rLXNlY3JldA==';

export const privyTimeoutError = {
  retryable: false,
  status: 0,
  code: 'network_error',
};

export const privyOutageError = {
  retryable: true,
  status: 503,
};
