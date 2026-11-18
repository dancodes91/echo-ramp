/**
 * Transactional email. Only the sender adapter knows a provider's API.
 */
export type EmailProviderId = 'resend';

export interface TransactionalEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Same key means the provider sends at most once. */
  idempotencyKey: string;
}

export interface EmailProvider {
  readonly id: EmailProviderId;
  send(email: TransactionalEmail): Promise<{ providerMessageId: string }>;
}

export class EmailDeliveryError extends Error {
  constructor(message: string, readonly status: number | null) {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}
