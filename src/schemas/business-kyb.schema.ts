import { z } from 'zod';

import { BusinessKybRelationship } from '../types/index.js';

export const businessKycCountries = ['GBR', 'USA', 'IMN'] as const;

export const createBusinessApplicationSchema = z.object({
  legal_name: z.string().trim().min(2).max(255),
  registration_number: z.string().trim().min(2).max(64),
  country: z.enum(businessKycCountries),
  applicant_relationship: z.nativeEnum(BusinessKybRelationship),
  activity: z.string().trim().min(2).max(255),
  intended_use: z.array(z.string().trim().min(1)).min(1).max(8),
  source_of_funds: z.string().trim().min(2).max(255),
  expected_volume: z.string().trim().min(1).max(64),
  currencies: z.array(z.string().trim().length(3)).min(1).max(8),
  regions: z.array(z.string().trim().min(2)).min(1).max(12),
});

export const businessApplicationAccountParamsSchema = z.object({
  accountId: z.string().uuid(),
});
