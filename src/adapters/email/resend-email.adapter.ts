import { z } from 'zod';

import {
  EmailDeliveryError,
  type EmailProvider,
  type TransactionalEmail,
} from '../contracts/email.provider.js';

const sendResponse = z.object({ id: z.string().min(1) });

export interface ResendEmailOptions {
  apiKey: string;
  from: string;
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** POST /emails with an Idempotency-Key, per https://resend.com/docs/api-reference/emails/send-email. */
export class ResendEmailProvider implements EmailProvider {
  readonly id = 'resend' as const;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: ResendEmailOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async send(email: TransactionalEmail): Promise<{ providerMessageId: string }> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.options.baseUrl.replace(/\/$/, '')}/emails`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': email.idempotencyKey,
        },
        body: JSON.stringify({
          from: this.options.from,
          to: [email.to],
          subject: email.subject,
          text: email.text,
          html: email.html,
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
      });
    } catch {
      throw new EmailDeliveryError('The email provider could not be reached', null);
    }
    if (!response.ok) {
      throw new EmailDeliveryError(`The email provider refused the message (HTTP ${response.status})`, response.status);
    }
    const parsed = sendResponse.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      throw new EmailDeliveryError('The email provider returned an unexpected response', response.status);
    }
    return { providerMessageId: parsed.data.id };
  }
}
