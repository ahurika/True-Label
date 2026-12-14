import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { VerificationOrchestrator } from '@/domain/providers/verification-orchestrator';

export const dynamic = 'force-dynamic';

const BaseVerifySchema = z.object({
  registrationNumber: z.string().optional().default(''),
  isNumberConfirmedByUser: z.boolean().default(false),
  brand: z.string().default(''),
  productName: z.string().default(''),
  manufacturer: z.string().optional(),
  isIdentityConfirmedByUser: z.boolean().default(false),
  category: z
    .enum([
      'medicine',
      'food',
      'beverage',
      'water',
      'cosmetic',
      'toothpaste',
      'device',
      'herbal',
      'household',
      'other',
    ])
    .default('other'),
  medicineStrength: z.string().optional(),
  isStrengthConfirmedByUser: z.boolean().optional(),
  batchNumber: z.string().optional(),
  expiryDate: z.string().optional(),
  barcodeData: z.string().optional(),
  authenticationCode: z.string().optional(),
  masProvider: z.enum(['sproxil', 'mpedigree', 'pharmasecure', 'savante', 'kezzler', 'unknown']).optional(),
  packText: z.string().optional(),
  isManuallyEntered: z.boolean().optional(),
  isNameSearch: z.boolean().optional(),
  allowAutomatedScan: z.boolean().optional(),
  preferConsumerVerdicts: z.boolean().optional(),
});

const VerifyRequestSchema = BaseVerifySchema.superRefine((data, ctx) => {
  // If not explicitly a name/applicant search, registration number is required
  if (!data.isNameSearch) {
    if (!data.registrationNumber || data.registrationNumber.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Registration number is required',
        path: ['registrationNumber'],
      });
    }
  } else {
    // When doing name search, at least productName, brand, or manufacturer is required
    const hasSearchTerm =
      (data.productName && data.productName.trim().length > 0) ||
      (data.brand && data.brand.trim().length > 0) ||
      (data.manufacturer && data.manufacturer.trim().length > 0) ||
      (data.registrationNumber && data.registrationNumber.trim().length > 0);

    if (!hasSearchTerm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Product name, brand, or manufacturer is required for search',
        path: ['productName'],
      });
    }
  }
});

/**
 * POST /api/verify
 * Executes TrueLabel provider-based verification & deterministic verdict evaluation.
 * Queries official statutory registries, public safety alerts, MAS authentication,
 * and GS1 traceability.
 * Pure deterministic selection (Zero-AI Verdict Law).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const validatedInput = VerifyRequestSchema.parse(body);

    // Unified verification request path through multi-provider orchestrator
    const orchestrator = new VerificationOrchestrator();
    const verificationResponse = await orchestrator.verify(
      {
        registrationNumber: validatedInput.registrationNumber,
        isNumberConfirmedByUser: validatedInput.isNumberConfirmedByUser,
        brand: validatedInput.brand,
        productName: validatedInput.productName || '',
        manufacturer: validatedInput.manufacturer,
        isIdentityConfirmedByUser: validatedInput.isIdentityConfirmedByUser,
        category: validatedInput.category,
        medicineStrength: validatedInput.medicineStrength,
        isStrengthConfirmedByUser: validatedInput.isStrengthConfirmedByUser,
        batchNumber: validatedInput.batchNumber,
        expiryDate: validatedInput.expiryDate,
        barcodeData: validatedInput.barcodeData,
        authenticationCode: validatedInput.authenticationCode,
        masProvider: validatedInput.masProvider,
        packText: validatedInput.packText,
        isManuallyEntered: validatedInput.isManuallyEntered,
        isNameSearch: validatedInput.isNameSearch,
      },
      {
        allowAutomatedScan: validatedInput.allowAutomatedScan,
        preferConsumerVerdicts: validatedInput.preferConsumerVerdicts,
      }
    );

    return NextResponse.json({
      success: true,
      result: verificationResponse,
      evidence: verificationResponse.evidence,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        {
          success: false,
          error: 'Validation failed',
          issues: err.errors,
        },
        { status: 400 }
      );
    }

    console.error('[Verify API] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: 'Verification evaluation failed',
        message: (err as Error)?.message || 'Internal evaluation error',
      },
      { status: 500 }
    );
  }
}
