import { z } from 'zod';

import { config } from '../config/index.js';
import { hashApiKey } from '../lib/crypto.js';
import { getCognitoPublicConfig, isCognitoConfigured, verifyCognitoIdToken } from '../lib/cognito-jwt.js';
import { AppError, UnauthorizedError } from '../errors/app.error.js';
import { integratorsRepo } from '../db/repositories/integrators.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { usersRepo } from '../db/repositories/users.repo.js';
import { DEV_INTEGRATOR, seedDevIntegrator } from '../db/seed.js';
import { SessionDirection } from '../types/index.js';
import { sessionService } from './session.service.js';

export const exchangeSessionSchema = z.object({
  id_token: z.string().min(1),
});

export const onRampSessionSchema = z.object({
  account_id: z.string().uuid().optional(),
  direction: z.enum(['on_ramp', 'off_ramp']).default('on_ramp'),
});

async function resolvePlatformIntegratorId(): Promise<string> {
  if (config.ECHO_PLATFORM_INTEGRATOR_ID) {
    const integrator = await integratorsRepo.findById(config.ECHO_PLATFORM_INTEGRATOR_ID);
    if (!integrator) {
      throw new AppError(
        'platform_integrator_missing',
        'ECHO_PLATFORM_INTEGRATOR_ID does not match an integrator',
        500,
      );
    }
    return integrator.id;
  }

  await seedDevIntegrator();
  const integrator = await integratorsRepo.findByApiKeyHash(hashApiKey(DEV_INTEGRATOR.apiKey));
  if (!integrator) {
    throw new AppError('platform_integrator_missing', 'Dev integrator could not be seeded', 500);
  }
  return integrator.id;
}

export class AuthService {
  getConfig() {
    return getCognitoPublicConfig();
  }

  async exchangeCognitoIdToken(idToken: string) {
    if (!isCognitoConfigured()) {
      throw new AppError('cognito_not_configured', 'Cognito is not configured', 503);
    }

    const claims = await verifyCognitoIdToken(idToken);
    const integratorId = await resolvePlatformIntegratorId();

    await usersRepo.upsert({
      integratorId,
      integratorUserId: claims.sub,
      email: claims.email,
    });

    const result = await sessionService.createSession({
      integratorId,
      integratorUserId: claims.sub,
      direction: SessionDirection.WalletToWallet,
      sourceAsset: 'RLUSD',
      targetAsset: 'RLUSD',
      idempotencyKey: `cognito-auth:${claims.sub}`,
      metadata: { auth: 'cognito_magic_link' },
    });

    return {
      client_token: result.clientToken,
      session_id: result.session.id,
      user_id: result.session.userId,
    };
  }

  async createOnRampSession(input: {
    userId: string;
    integratorId: string;
    accountId?: string;
    direction?: 'on_ramp' | 'off_ramp';
  }) {
    const user = await usersRepo.findById(input.userId);
    if (!user || user.integratorId !== input.integratorId) {
      throw new UnauthorizedError('User not found for session');
    }

    const direction =
      input.direction === 'off_ramp' ? SessionDirection.OffRamp : SessionDirection.OnRamp;
    const sourceAsset = direction === SessionDirection.OnRamp ? 'USD' : 'RLUSD';
    const targetAsset = direction === SessionDirection.OnRamp ? 'RLUSD' : 'USD';

    const result = await sessionService.createSession({
      integratorId: input.integratorId,
      integratorUserId: user.integratorUserId,
      direction,
      sourceAsset,
      targetAsset,
      idempotencyKey: `cognito-ramp:${direction}:${user.integratorUserId}:${input.accountId ?? 'personal'}:${Date.now()}`,
      accountId: input.accountId,
      metadata: { auth: 'cognito_magic_link', purpose: 'native_add_money' },
    });

    return {
      client_token: result.clientToken,
      session_id: result.session.id,
      user_id: result.session.userId,
    };
  }

  async logout(sessionId: string): Promise<void> {
    await sessionsRepo.incrementClientTokenVersion(sessionId);
  }
}

export const authService = new AuthService();
