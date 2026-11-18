import { emailProvider } from '../adapters/email/index.js';
import { EmailDeliveryError, type EmailProvider } from '../adapters/contracts/email.provider.js';
import { config } from '../config/index.js';
import { outboundEmailsRepo, type OutboundEmailSubject } from '../db/repositories/outbound-emails.repo.js';
import { logger } from '../lib/logger.js';

export interface InvitationEmailInput {
  invitationId: string;
  email: string | null;
  token: string;
  purpose: 'counterparty' | 'member';
  invitingBusinessName: string;
  expiresAt: Date;
}

export interface InvitationEmailDeps {
  provider: () => EmailProvider | null;
  appUrl: () => string | undefined;
  repo: Pick<typeof outboundEmailsRepo, 'begin' | 'markSent' | 'markFailed'>;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** The token sits in the fragment so it never reaches a server log or a Referer header. */
export function invitationLink(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/$/, '')}/platform/invitations#${encodeURIComponent(token)}`;
}

export function invitationMessage(input: InvitationEmailInput, link: string) {
  const business = input.invitingBusinessName.replace(/[\r\n]+/g, ' ').slice(0, 120);
  const expires = input.expiresAt.toISOString().slice(0, 10);
  const what = input.purpose === 'counterparty'
    ? 'to open a shared trade workspace with them on Rheza'
    : 'to join their trade workspace on Rheza';
  const subject = `${business} invited you ${what}`;
  const text = [
    `${business} invited you ${what}.`,
    '',
    `Open the invitation: ${link}`,
    '',
    `The link works once and expires on ${expires} (UTC). Sign in with this email address to accept it.`,
    'Joining a workspace does not move money and does not make you a representative of either business.',
    'If you did not expect this, ignore this email.',
  ].join('\n');
  const html = [
    `<p>${escapeHtml(business)} invited you ${escapeHtml(what)}.</p>`,
    `<p><a href="${escapeHtml(link)}">Open the invitation</a></p>`,
    `<p>The link works once and expires on ${escapeHtml(expires)} (UTC). Sign in with this email address to accept it.</p>`,
    '<p>Joining a workspace does not move money and does not make you a representative of either business.</p>',
    '<p>If you did not expect this, ignore this email.</p>',
  ].join('');
  return { subject, text, html };
}

export interface TradeParticipantEmailInput {
  participantId: string;
  tradeId: string;
  email: string;
  invitingBusinessName: string;
  canAttach: boolean;
}

export function tradeParticipantMessage(input: TradeParticipantEmailInput, link: string) {
  const business = input.invitingBusinessName.replace(/[\r\n]+/g, ' ').slice(0, 120);
  const can = input.canAttach ? 'view, message, and add documents' : 'view and message';
  const subject = `${business} added you to a trade on Rheza`;
  const text = [
    `${business} added you to a trade on Rheza as a guest. You can ${can}.`,
    '',
    `Open the trade: ${link}`,
    '',
    'Sign in with this email address to see it. A guest cannot sign terms, approve a release, or see either business\'s private funding.',
    'If you did not expect this, ignore this email.',
  ].join('\n');
  const html = [
    `<p>${escapeHtml(business)} added you to a trade on Rheza as a guest. You can ${escapeHtml(can)}.</p>`,
    `<p><a href="${escapeHtml(link)}">Open the trade</a></p>`,
    '<p>Sign in with this email address to see it. A guest cannot sign terms, approve a release, or see either business&#39;s private funding.</p>',
    '<p>If you did not expect this, ignore this email.</p>',
  ].join('');
  return { subject, text, html };
}

export function createInvitationEmailService(deps: InvitationEmailDeps) {
  async function deliver(
    subject: OutboundEmailSubject,
    idempotencyKey: string,
    to: string,
    compose: (appUrl: string) => { subject: string; text: string; html: string },
  ): Promise<{ emailSent: boolean }> {
    const provider = deps.provider();
    const appUrl = deps.appUrl();
    if (!provider || !appUrl) return { emailSent: false };
    const claim = await deps.repo.begin({ ...subject, provider: provider.id, idempotencyKey });
    if (!claim.claimed) return { emailSent: claim.status === 'sent' };
    let providerMessageId: string;
    try {
      const sent = await provider.send({ to, ...compose(appUrl), idempotencyKey });
      providerMessageId = sent.providerMessageId;
    } catch (error) {
      const reason = error instanceof EmailDeliveryError ? error.message : 'Unexpected email delivery failure';
      await deps.repo.markFailed(claim.id, reason);
      logger.warn({ purpose: subject.purpose, idempotencyKey, provider: provider.id, reason }, 'transactional email not sent');
      return { emailSent: false };
    }
    await deps.repo.markSent(claim.id, providerMessageId);
    return { emailSent: true };
  }

  return {
    /**
     * Sends at most one email per invitation. A delivery failure never undoes
     * the invitation; the caller reports `emailSent: false` and the inviter
     * still has the one-time link.
     */
    async send(input: InvitationEmailInput): Promise<{ emailSent: boolean }> {
      if (!input.email) return { emailSent: false };
      return deliver(
        { purpose: 'workspace_invitation', invitationId: input.invitationId },
        `workspace-invitation:${input.invitationId}`,
        input.email,
        (appUrl) => invitationMessage(input, invitationLink(appUrl, input.token)),
      );
    },

    /** Tells a guest added by email where the trade is. The link carries no secret. */
    async sendTradeParticipant(input: TradeParticipantEmailInput): Promise<{ emailSent: boolean }> {
      return deliver(
        { purpose: 'trade_participant', participantId: input.participantId },
        `trade-participant:${input.participantId}`,
        input.email,
        (appUrl) => tradeParticipantMessage(input, `${appUrl.replace(/\/$/, '')}/platform/trades/${input.tradeId}`),
      );
    },
  };
}

export const invitationEmailService = createInvitationEmailService({
  provider: emailProvider,
  appUrl: () => config.PLATFORM_APP_URL,
  repo: outboundEmailsRepo,
});
