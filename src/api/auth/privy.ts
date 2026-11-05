/**
 * Platform login. Exchanges a Privy access token for an Echo platform token.
 *
 * Routes are named for the business concept rather than the provider (rule 24)
 * beyond this one exchange, which is genuinely Privy-specific because the
 * inbound credential is Privy's. Adding a second IdP adds a sibling route; the
 * platform token and everything downstream stay the same.
 */
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { parseBody, parseParams } from '../../lib/validate.js';
import { requirePrivyUser } from '../../middleware/privy-auth.js';
import { platformAuthService, type PlatformSession } from '../../services/platform-auth.service.js';
import { UnauthorizedError } from '../../errors/app.error.js';
import { verifyPlatformToken } from '../../lib/jwt.js';
import { z } from 'zod';

const accountIdParams = z.object({ accountId: z.string().uuid() });
const switchBody = z.object({ account_id: z.string().uuid() }).optional();
const signInBody = z.object({
  invitation_token: z.string().min(20).max(200).nullable().optional(),
}).optional();

function toResponse(session: PlatformSession) {
  return {
    token: session.token,
    user: { id: session.userId },
    active_account_id: session.activeAccountId,
    invitation_joined: session.invitationJoined,
    invitation_error: session.invitationError,
    accounts: session.accounts.map((account) => ({
      id: account.id,
      type: account.type,
      display_name: account.displayName,
      status: account.status,
      role: account.role,
    })),
  };
}

export const privyAuthRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  /** Sign in, creating the Echo user and personal account on first visit. */
  app.post('/privy/sessions', async (request, reply) => {
    const claims = await requirePrivyUser(request);
    const body = parseBody(signInBody, request.body ?? {});

    const session = await platformAuthService.signIn({
      privyDid: claims.did,
      ipAddress: request.ip,
      invitationToken: body?.invitation_token,
    });

    return reply.status(201).send(toResponse(session));
  });

  /** Re-issue the token against another account the caller can access. */
  app.post('/accounts/:accountId/sessions', async (request, reply) => {
    const { accountId } = parseParams(accountIdParams, request.params);
    // Accept the id in the body too, but only if it agrees with the path.
    const body = parseBody(switchBody, request.body);
    if (body?.account_id && body.account_id !== accountId) {
      throw new UnauthorizedError('Account id mismatch');
    }

    const current = await requirePlatformToken(request.headers.authorization);
    const session = await platformAuthService.switchAccount({
      userId: current.userId,
      integratorId: current.integratorId,
      accountId,
    });

    return reply.status(201).send(toResponse(session));
  });
};

async function requirePlatformToken(authorization: string | undefined) {
  if (!authorization?.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing platform token');
  }
  try {
    return await verifyPlatformToken(authorization.slice(7));
  } catch {
    throw new UnauthorizedError('Invalid platform token');
  }
}
