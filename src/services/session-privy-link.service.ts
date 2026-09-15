/**
 * Binds a Privy DID to the Rheza user that owns an integrator ramp session.
 *
 * Partner embeds must not call `POST /v1/auth/privy/sessions`: that path creates
 * a platform user under PLATFORM_INTEGRATOR_ID and would split identity from
 * the integrator's `integrator_user_id`. This bind keeps `end_users.id` as the
 * primary identifier and stores the DID only as an external reference.
 */
import { verifyPrivyAccessToken } from '../adapters/privy/privy-access-token.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { AppError, UnauthorizedError } from '../errors/app.error.js';
import { auditService } from './audit.service.js';

export interface PrivyLinkResult {
  readonly userId: string;
  readonly privyDid: string;
  readonly linked: boolean;
}

export class SessionPrivyLinkService {
  async link(input: {
    userId: string;
    sessionId: string;
    privyAccessToken: string;
    ipAddress?: string | null;
  }): Promise<PrivyLinkResult> {
    const claims = await verifyPrivyAccessToken(input.privyAccessToken);
    const byUser = await privyIdentitiesRepo.findByUserId(input.userId);
    const byDid = await privyIdentitiesRepo.findByDid(claims.did);

    if (byUser && byUser.privyDid !== claims.did) {
      throw new AppError(
        'identity_conflict',
        'This Rheza user is already linked to a different Privy identity',
        409,
      );
    }

    if (byDid && byDid.userId !== input.userId) {
      throw new AppError(
        'identity_conflict',
        'This Privy identity is already linked to a different Rheza user',
        409,
      );
    }

    if (byUser && byUser.privyDid === claims.did) {
      return { userId: input.userId, privyDid: claims.did, linked: false };
    }

    await privyIdentitiesRepo.link({ userId: input.userId, privyDid: claims.did });

    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'session.privy_linked',
      resourceType: 'end_user',
      resourceId: input.userId,
      changes: { provider: 'privy', session_id: input.sessionId },
      ipAddress: input.ipAddress ?? null,
    });

    return { userId: input.userId, privyDid: claims.did, linked: true };
  }
}

export const sessionPrivyLinkService = new SessionPrivyLinkService();

export function requireRampSession(session: { sessionId: string; userId: string } | undefined): {
  sessionId: string;
  userId: string;
} {
  if (!session) {
    throw new UnauthorizedError('A ramp session token is required');
  }
  return session;
}
