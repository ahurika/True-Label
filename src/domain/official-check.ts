import { z } from 'zod';

export type OfficialRegisterId = 'napams' | 'greenbook';

export type OfficialCheckOutcome = 'found' | 'not_found' | 'unclear';

export type OfficialRecordStatusInput = 'active' | 'expired' | 'inactive' | 'unknown';

export interface OfficialCheckInput {
  outcome: OfficialCheckOutcome;
  registerSearched: OfficialRegisterId;
  productName?: string;
  maker?: string;
  status?: OfficialRecordStatusInput;
  expiresOn?: string;
  exactNumberConfirmed?: boolean;
  enteredAt: string;
}

export const OfficialCheckInputSchema = z
  .object({
    outcome: z.enum(['found', 'not_found', 'unclear']),
    registerSearched: z.enum(['napams', 'greenbook']),
    productName: z.string().trim().max(240).optional(),
    maker: z.string().trim().max(240).optional(),
    status: z.enum(['active', 'expired', 'inactive', 'unknown']).optional(),
    expiresOn: z.string().trim().max(64).optional(),
    exactNumberConfirmed: z.boolean().optional(),
    enteredAt: z.string().datetime({ offset: true }).or(z.string().min(8).max(64)),
  })
  .superRefine((data, ctx) => {
    if (data.outcome === 'found') {
      if (!data.productName || data.productName.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter the product name shown on NAFDAC’s page.',
          path: ['productName'],
        });
      }
      if (!data.maker || data.maker.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter the manufacturer or applicant shown on NAFDAC’s page.',
          path: ['maker'],
        });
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
        timeZone: 'Africa/Lagos',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
  return `Based on the NAFDAC result you entered on ${dateText}`;
}
