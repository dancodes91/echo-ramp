/**
 * First-party `/platform` users are stored as end_users of this integrator.
 *
 * The UUID is stable across environments so `PLATFORM_INTEGRATOR_ID` can be
 * copied from `.env.example` after `npm run seed`. Partner Server API keys
 * belong to other integrator rows, never this one.
 */
export const RHEZA_PLATFORM_INTEGRATOR_ID = '11111111-1111-4111-8111-111111111111';

export const RHEZA_PLATFORM_INTEGRATOR_NAME = 'Rheza Platform';
