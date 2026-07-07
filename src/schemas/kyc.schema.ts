import { z } from 'zod';

import { KycLevel } from '../types/index.js';

export const initiateKycSchema = z.object({
  level: z.nativeEnum(KycLevel).optional(),
});
