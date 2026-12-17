import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createShareRecord } from '@/lib/server/share-store';
import { getScanRecord } from '@/lib/server/scan-store';
import { ConfirmedPackInput, ProductCategory } from '@/domain/types';
import { OfficialCheckInputSchema } from '@/domain/official-check';
import { VerificationOrchestrator } from '@/domain/providers/verification-orchestrator';
import { CombinedVerdictResult } from '@/domain/verdict-engine';

export const runtime = 'nodejs';

const ShareRequestSchema = z.object({
  scanId: z.string().optional(),
  preferConsumerVerdicts: z.boolean().optional(),
  confirmedPack: z
    .object({
      registrationNumber: z.string(),
      brand: z.string(),
      productName: z.string(),
      manufacturer: z.string().optional(),
      applicant: z.string().optional(),
      category: z.enum([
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
      ]),
      medicineStrength: z.string().optional(),
      dosageForm: z.string().optional(),
      batchNumber: z.string().optional(),
      expiryDate: z.string().optional(),
      expiryFormatPreference: z.enum(['DDMMYY', 'YYMMDD', 'DDMMYYYY', 'YYYYMMDD']).optional(),
      isManuallyEntered: z.boolean().optional(),
      isNumberConfirmedByUser: z.boolean().default(true),
      isIdentityConfirmedByUser: z.boolean().default(true),
      isStrengthConfirmedByUser: z.boolean().optional(),
      officialCheck: OfficialCheckInputSchema.optional(),
    })
    .optional(),
});

/**
 * POST /api/shares
 * Creates a server-held read-only share record.
 * Whenever confirmedPack/officialCheck is supplied, the server recomputes
 * the deterministic verdict from inputs so client claims are never trusted blindly.
 * Zero photographs and zero personal data are persisted.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const validation = ShareRequestSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          code: 'INVALID_INPUT',
          message: 'Invalid share creation request.',
          retryable: false,
        },
        { status: 400 }
      );
    }

    const { scanId, confirmedPack, preferConsumerVerdicts } = validation.data;

    let packData: ConfirmedPackInput | undefined = confirmedPack
      ? ({
          ...confirmedPack,
          category: confirmedPack.category as ProductCategory,
        } as ConfirmedPackInput)
      : undefined;
    let verdictData: CombinedVerdictResult | undefined;

    if (scanId && !packData) {
      const scan = await getScanRecord(scanId);
      if (scan && scan.confirmedInput && scan.verdictResult) {
        packData = scan.confirmedInput;
        verdictData = scan.verdictResult;
      }
    } else if (packData) {
      // Server always recomputes deterministically from inputs (including OfficialCheckInput)
      const orchestrator = new VerificationOrchestrator();
      verdictData = await orchestrator.verify(
        {
          scanId,
          registrationNumber: packData.registrationNumber,
          isNumberConfirmedByUser: packData.isNumberConfirmedByUser,
          brand: packData.brand,
          productName: packData.productName,
          manufacturer: packData.manufacturer,
          applicant: packData.applicant,
          isIdentityConfirmedByUser: packData.isIdentityConfirmedByUser,
          category: packData.category,
          medicineStrength: packData.medicineStrength,
          isStrengthConfirmedByUser: packData.isStrengthConfirmedByUser,
          batchNumber: packData.batchNumber,
          expiryDate: packData.expiryDate,
          expiryFormatPreference: packData.expiryFormatPreference,
          isManuallyEntered: packData.isManuallyEntered,
          officialCheck: packData.officialCheck,
          persistAudit: false,
        },
        {
          allowAutomatedScan: true,
          preferConsumerVerdicts: preferConsumerVerdicts ?? true,
        }
      );
    }

    if (!packData || !verdictData) {
      return NextResponse.json(
        {
          code: 'CONFIRMATION_REQUIRED',
          message: 'A validated verdict and confirmed pack details are required to generate a share record.',
          retryable: false,
        },
        { status: 400 }
      );
    }

    const share = await createShareRecord(packData, verdictData);

    const origin = req.nextUrl.origin || 'http://localhost:3000';
    const shareUrl = `${origin}/shares/${share.token}`;

    return NextResponse.json({
      success: true,
      token: share.token,
      shareUrl,
      expiresAt: share.expiresAt,
    });
  } catch (error) {
    console.error('[POST /api/shares] Share generation error:', error);
    return NextResponse.json(
      {
        code: 'INTERNAL_ERROR',
        message: 'Could not generate share link.',
        retryable: true,
      },
      { status: 500 }
    );
  }
}
