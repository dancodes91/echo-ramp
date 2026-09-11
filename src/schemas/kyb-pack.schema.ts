import { z } from 'zod';

const addressSchema = z.object({
  country: z.string().min(2).max(64),
  city: z.string().min(1).max(128),
  addressLine1: z.string().min(1).max(255),
  addressLine2: z.string().max(255).optional(),
  postcode: z.string().min(1).max(32),
});

const partySchema = z.object({
  name: z.string().min(1).max(255),
  email: z.string().email().max(255),
  idNumber: z.string().max(64).optional(),
  ownershipPercentage: z.string().max(16).optional(),
});

const partyDraftSchema = z.object({
  name: z.string().max(255).optional(),
  email: z.string().max(255).optional(),
  idNumber: z.string().max(64).optional(),
  ownershipPercentage: z.string().max(16).optional(),
});

const documentRefSchema = z.object({
  type: z.string().min(1).max(64),
  fileName: z.string().max(255).optional(),
});

const documentDraftSchema = z.object({
  type: z.string().max(64).optional(),
  fileName: z.string().max(255).optional(),
});

/** Draft saves are partial. Submit validates the required Echo pack fields. */
export const kybPackDraftSchema = z.object({
  legalBusinessName: z.string().max(255).optional(),
  businessTradeName: z.string().max(255).optional(),
  businessRegistrationNumber: z.string().max(64).optional(),
  countryOfRegistration: z.string().max(64).optional(),
  taxIdNumber: z.string().max(64).optional(),
  incorporationDate: z.string().max(32).optional(),
  businessLegalForm: z.string().max(64).optional(),
  industry: z.string().max(128).optional(),
  registeredAddress: addressSchema.partial().optional(),
  hasOperationalAddress: z.enum(['yes', 'no']).optional(),
  operationalAddress: addressSchema.partial().optional(),
  directors: z.array(partyDraftSchema).max(20).optional(),
  beneficialOwners: z.array(partyDraftSchema).max(20).optional(),
  businessDocuments: z.array(documentDraftSchema).max(20).optional(),
  contactEmail: z
    .string()
    .max(255)
    .optional()
    .refine((value) => !value || /@/.test(value), 'Invalid email'),
  businessPhone: z.string().max(64).optional(),
  businessWebsite: z.string().max(255).optional(),
  businessActivityDescription: z.string().max(4000).optional(),
  intendedAccountUse: z.array(z.string().max(64)).max(20).optional(),
  primarySourceOfFunds: z.string().max(64).optional(),
  expectedMonthlyVolume: z.string().max(32).optional(),
  typicalTransactionSize: z.string().max(32).optional(),
  primaryCurrencies: z.array(z.string().max(8)).max(20).optional(),
  primaryCounterpartyRegions: z.array(z.string().max(64)).max(20).optional(),
  acceptTerms: z.boolean().optional(),
});

export const kybPackSubmitSchema = kybPackDraftSchema.extend({
  legalBusinessName: z.string().min(1).max(255),
  businessRegistrationNumber: z.string().min(1).max(64),
  countryOfRegistration: z.string().min(2).max(64),
  registeredAddress: addressSchema,
  directors: z.array(partySchema).min(1).max(20),
  beneficialOwners: z.array(partySchema).min(1).max(20),
  businessDocuments: z.array(documentRefSchema).max(20).optional(),
  contactEmail: z.string().email().max(255),
  businessActivityDescription: z.string().min(1).max(4000),
  acceptTerms: z.literal(true),
});

export const upsertKybPackSchema = z.object({
  pack: kybPackDraftSchema,
  submit: z.boolean().optional(),
});

export type KybPackDraft = z.infer<typeof kybPackDraftSchema>;
export type KybPackSubmitted = z.infer<typeof kybPackSubmitSchema>;
