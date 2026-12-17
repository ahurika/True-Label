import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { VerificationOrchestrator } from '@/domain/providers/verification-orchestrator';
import { OfficialCheckInputSchema } from '@/domain/official-check';
import { checkClientRateLimit } from '@/lib/server/verification-cache';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 25;

const BaseVerifySchema = z.object({
  scanId: z.string().max(120).optional(),
  registrationNumber: z.string().max(64).optional().default(''),
  isNumberConfirmedByUser: z.boolean().default(false),
  brand: z.string().max(200).default(''),
  productName: z.string().max(240).default(''),
  manufacturer: z.string().max(240).optional(),
  applicant: z.string().max(240).optional(),
  activeIngredients: z.string().max(400).optional(),
  dosageForm: z.string().max(120).optional(),
  countryOfManufacture: z.string().max(120).optional(),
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
  medicineStrength: z.string().max(120).optional(),
  isStrengthConfirmedByUser: z.boolean().optional(),
  batchNumber: z.string().max(120).optional(),
  manufactureDate: z.string().max(64).optional(),
  expiryDate: z.string().max(64).optional(),
  expiryFormatPreference: z.enum(['DDMMYY', 'YYMMDD', 'DDMMYYYY', 'YYYYMMDD']).optional(),
  serialNumber: z.string().max(128).optional(),
  barcodeData: z.string().max(512).optional(),
  authenticationCode: z.string().max(64).optional(),
  masProvider: z.enum(['sproxil', 'mpedigree', 'pharmasecure', 'savante', 'kezzler', 'unknown']).optional(),
  packText: z.string().max(2000).optional(),
  isManuallyEntered: z.boolean().optional(),
  isNameSearch: z.boolean().optional(),
  allowAutomatedScan: z.boolean().optional(),
  preferConsumerVerdicts: z.boolean().optional(),
  officialCheck: OfficialCheckInputSchema.optional(),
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
      (data.applicant && data.applicant.trim().length > 0) ||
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
    // 1. Per-client sliding-window rate limiting across serverless instances
    const forwardedIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim();

    if (forwardedIp || process.env.NODE_ENV !== 'test') {
      const rl = await checkClientRateLimit(forwardedIp || 'global-anonymous', 30);
      if (!rl.allowed) {
        return NextResponse.json(
          {
            success: false,
            error: 'Too many verification requests. Please wait a minute and try again.',
          },
          { status: 429, headers: { 'Retry-After': '60' } }
        );
      }
    }

    // 2. Payload size cap (64 KB) before parsing JSON
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > 64 * 1024) {
      return NextResponse.json(
        {
          success: false,
          error: 'Verification payload exceeds maximum allowed size.',
        },
        { status: 413 }
      );
    }

    const body = JSON.parse(rawBody);
    const validatedInput = VerifyRequestSchema.parse(body);

    // Unified verification request path through multi-provider orchestrator
    const orchestrator = new VerificationOrchestrator();
    const verificationResponse = await orchestrator.verify(
      {
        scanId: validatedInput.scanId,
        registrationNumber: validatedInput.registrationNumber,
        isNumberConfirmedByUser: validatedInput.isNumberConfirmedByUser,
        brand: validatedInput.brand,
        productName: validatedInput.productName || '',
        manufacturer: validatedInput.manufacturer,
        applicant: validatedInput.applicant,
        activeIngredients: validatedInput.activeIngredients,
        dosageForm: validatedInput.dosageForm,
        countryOfManufacture: validatedInput.countryOfManufacture,
        isIdentityConfirmedByUser: validatedInput.isIdentityConfirmedByUser,
        category: validatedInput.category,
        medicineStrength: validatedInput.medicineStrength,
        isStrengthConfirmedByUser: validatedInput.isStrengthConfirmedByUser,
        batchNumber: validatedInput.batchNumber,
        manufactureDate: validatedInput.manufactureDate,
        expiryDate: validatedInput.expiryDate,
        expiryFormatPreference: validatedInput.expiryFormatPreference,
        serialNumber: validatedInput.serialNumber,
        barcodeData: validatedInput.barcodeData,
        authenticationCode: validatedInput.authenticationCode,
        masProvider: validatedInput.masProvider,
        packText: validatedInput.packText,
        isManuallyEntered: validatedInput.isManuallyEntered,
        isNameSearch: validatedInput.isNameSearch,
        officialCheck: validatedInput.officialCheck,
        persistAudit: validatedInput.officialCheck ? false : undefined,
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
      structured: verificationResponse.structured,
      auditId: verificationResponse.auditId,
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

    if (err instanceof SyntaxError) {
      return NextResponse.json(
        {
          success: false,
          error: 'Malformed JSON payload',
        },
        { status: 400 }
      );
    }

    console.error('[Verify API] Verification failure:', (err as Error)?.name || 'UnknownError');
    return NextResponse.json(
      {
        success: false,
        error: 'Verification evaluation failed',
      },
      { status: 500 }
    );
  }
}
