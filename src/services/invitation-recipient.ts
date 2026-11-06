import { z } from 'zod';

import { getPrivyClient } from '../adapters/privy/privy.client.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { AppError } from '../errors/app.error.js';

const linkedAccountSchema = z
  .object({
    type: z.string(),
    address: z.string().optional(),
    email: z.string().optional(),
    verified_at: z.number().nullable().optional(),
    first_verified_at: z.number().nullable().optional(),
    latest_verified_at: z.number().nullable().optional(),
  })
  .passthrough();

const privyUserSchema = z
  .object({
    linked_accounts: z.array(linkedAccountSchema).optional(),
  })
  .passthrough();

function unverified(): AppError {
  return new AppError(
    'invitation_recipient_unverified',
    'This invitation can be accepted only with a verified email on the signed-in account.',
    403,
  );
}

function verifiedAddress(account: z.infer<typeof linkedAccountSchema>): string | null {
  const verifiedAt = account.verified_at ?? account.first_verified_at ?? account.latest_verified_at;
  if (!verifiedAt) {
    return null;
  }
  if (account.type === 'email' && account.address?.includes('@')) {
    return account.address.trim().toLowerCase();
  }
  if (account.email?.includes('@')) {
    return account.email.trim().toLowerCase();
  }
  return null;
}

/** Emails Privy marks as verified on a user payload. Unverified email accounts are omitted. */
export function verifiedEmailsFromPrivyUser(payload: unknown): string[] {
  const parsed = privyUserSchema.safeParse(payload);
  if (!parsed.success) {
    return [];
  }
  const emails = new Set<string>();
  for (const account of parsed.data.linked_accounts ?? []) {
    const address = verifiedAddress(account);
    if (address) {
      emails.add(address);
    }
  }
  return [...emails];
}

async function readVerifiedEmails(userId: string): Promise<string[]> {
  const identity = await privyIdentitiesRepo.findByUserId(userId);
  if (!identity?.privyUserId) {
    throw unverified();
  }
  let user: z.infer<typeof privyUserSchema>;
  try {
    user = await getPrivyClient().request({
      method: 'GET',
      path: `/users/${encodeURIComponent(identity.privyUserId)}`,
      schema: privyUserSchema,
    });
  } catch {
    throw unverified();
  }
  return verifiedEmailsFromPrivyUser(user);
}

type EmailReader = (userId: string) => Promise<string[]>;

let reader: EmailReader = readVerifiedEmails;

/** Test seam. Production always reads the Privy user linked to the authenticated Rheza user. */
export function setInvitationEmailReaderForTests(next: EmailReader | null): void {
  reader = next ?? readVerifiedEmails;
}

export async function assertInvitationRecipient(userId: string, email: string): Promise<void> {
  let emails: string[];
  try {
    emails = await reader(userId);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw unverified();
  }
  const expected = email.trim().toLowerCase();
  if (!emails.some((value) => value === expected)) {
    throw unverified();
  }
}
