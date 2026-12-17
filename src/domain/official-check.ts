import { z } from 'zod';

export type OfficialRegisterId = 'napams' | 'greenbook';

export type OfficialCheckOutcome = 'found' | 'not_found' | 'unclear';

export type OfficialRecordStatusInput =
  | 'active'
  | 'ongoing_renewal'
  | 'expired'
  | 'inactive'
  | 'unknown';

/**
 * User-entered result from an official NAFDAC portal lookup.
 * Preserves register-specific fields without conflating NAPAMS Manufacturer
 * with Greenbook Applicant Name.
 */
export interface OfficialCheckInput {
  outcome: OfficialCheckOutcome;
  registerSearched: OfficialRegisterId;
  productName?: string;
  /** Physical manufacturer (shown on NAPAMS: "Manufacturer") */
  manufacturer?: string;
  /** Marketing Authorization Holder / applicant (shown on Greenbook: "Applicant Name") */
  applicant?: string;
  /** Legacy backward-compatible alias; resolved by registerSearched only when manufacturer/applicant omitted */
  maker?: string;
  productCategory?: string;
  /** Shown on NAPAMS: "Product Source" (e.g. Nigerian Products) */
  productSource?: string;
  /** Shown on NAPAMS ("Date Approved") and Greenbook ("Approval Date") */
  dateApproved?: string;
  /** Shown on NAPAMS ("Expiry Date" — 5-year registration validity) */
  expiresOn?: string;
  /** Shown on NAPAMS ("Active Ingredient") and Greenbook ("Active Ingredient") */
  activeIngredient?: string;
  /** Shown on Greenbook ("Form") */
  dosageForm?: string;
  /** Shown on Greenbook ("ROA" — Route of Administration) */
  roa?: string;
  /** Shown on Greenbook ("Strength") */
  strength?: string;
  /** Shown on Greenbook ("Status", including "Ongoing Renewal") */
  status?: OfficialRecordStatusInput;
  exactNumberConfirmed?: boolean;
  enteredAt: string;
}

export const OfficialCheckInputSchema = z
  .object({
    outcome: z.enum(['found', 'not_found', 'unclear']),
    registerSearched: z.enum(['napams', 'greenbook']),
    productName: z.string().trim().max(240).optional(),
    manufacturer: z.string().trim().max(240).optional(),
    applicant: z.string().trim().max(240).optional(),
    maker: z.string().trim().max(240).optional(),
    productCategory: z.string().trim().max(120).optional(),
    productSource: z.string().trim().max(120).optional(),
    dateApproved: z.string().trim().max(64).optional(),
    expiresOn: z.string().trim().max(64).optional(),
    activeIngredient: z.string().trim().max(500).optional(),
    dosageForm: z.string().trim().max(120).optional(),
    roa: z.string().trim().max(120).optional(),
    strength: z.string().trim().max(120).optional(),
    status: z
      .enum(['active', 'ongoing_renewal', 'expired', 'inactive', 'unknown'])
      .optional(),
    exactNumberConfirmed: z.boolean().optional(),
    enteredAt: z.string().datetime({ offset: true }).or(z.string().min(8).max(64)),
  })
  .superRefine((data, ctx) => {
    if (data.outcome === 'found') {
      if (!data.productName || data.productName.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter the Product Name shown on NAFDAC’s page.',
          path: ['productName'],
        });
      }
      if (data.registerSearched === 'napams') {
        const hasManufacturer = Boolean(
          (data.manufacturer && data.manufacturer.trim().length > 0) ||
            (data.maker && data.maker.trim().length > 0)
        );
        if (!hasManufacturer) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Enter the Manufacturer shown on NAPAMS.',
            path: ['manufacturer'],
          });
        }
      } else {
        const hasApplicant = Boolean(
          (data.applicant && data.applicant.trim().length > 0) ||
            (data.maker && data.maker.trim().length > 0)
        );
        if (!hasApplicant) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Enter the Applicant Name shown on NAFDAC Greenbook.',
            path: ['applicant'],
          });
        }
      }
    }
    if (data.outcome === 'not_found' && data.exactNumberConfirmed !== true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Confirm that you typed the exact registration number.',
        path: ['exactNumberConfirmed'],
      });
    }
  });

/**
 * Formats user-entered official check attribution strictly per governance rule:
 * "Based on the NAFDAC result you entered on [date]"
 */
export function formatUserEnteredEvidenceLabel(enteredAt: string): string {
  const parsed = new Date(enteredAt);
  const dateText = isNaN(parsed.getTime())
    ? enteredAt
    : parsed.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
  return `Based on the NAFDAC result you entered on ${dateText}`;
}
