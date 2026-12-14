import { Prisma } from '@prisma/client';
import { prisma, isDatabaseConfigured } from './index';
import {
  AuthenticityVerificationState,
  ExtractedVerificationAttributes,
  OverallVerificationState,
  PackagingConsistencyItem,
  RegistryVerificationState,
  SourceConsultedRecord,
} from '@/domain/verification/types';

export interface SaveVerificationAuditInput {
  scanId?: string;
  extracted: ExtractedVerificationAttributes;
  sourcesConsulted: SourceConsultedRecord[];
  sourceResponseStatus: string;
  matchingEvidence?: Record<string, unknown>;
  mismatchDetails: PackagingConsistencyItem[];
  registrationStatus: RegistryVerificationState;
  authenticityStatus: AuthenticityVerificationState;
  overallState: OverallVerificationState;
  cacheStatus: 'hit' | 'miss' | 'partial' | 'none';
}

/**
 * Persists a non-sensitive verification audit record in PostgreSQL.
 * Strictly excludes raw scratch PINs, private API keys, and personal data.
 * Fails gracefully with a console warning if DB is unavailable or unmigrated.
 */
export async function recordVerificationAudit(
  input: SaveVerificationAuditInput
): Promise<string | null> {
  if (!isDatabaseConfigured()) {
    return null;
  }

  try {
    const created = await prisma.verificationAudit.create({
      data: {
        scanId: input.scanId || null,
        productIdentifiers: {
          registrationNumber: input.extracted.registrationNumber || null,
          batchNumber: input.extracted.batchNumber || null,
          gtin: input.extracted.barcodeData ? '[PARSED_BARCODE_PRESENT]' : null,
          serialNumber: input.extracted.serialNumber ? '[SERIAL_PRESENT]' : null,
        } as Prisma.InputJsonValue,
        extractedAttributes: {
          productName: input.extracted.productName || null,
          brand: input.extracted.brand || null,
          manufacturer: input.extracted.manufacturer || null,
          applicant: input.extracted.applicant || null,
          activeIngredients: input.extracted.activeIngredients || null,
          dosageForm: input.extracted.dosageForm || null,
          strength: input.extracted.strength || null,
          category: input.extracted.category,
          countryOfManufacture: input.extracted.countryOfManufacture || null,
          expiryDate: input.extracted.expiryDate || null,
        } as Prisma.InputJsonValue,
        sourcesConsulted: input.sourcesConsulted as unknown as Prisma.InputJsonValue,
        sourceResponseStatus: input.sourceResponseStatus,
        matchingEvidence: (input.matchingEvidence || null) as Prisma.InputJsonValue,
        mismatchDetails: input.mismatchDetails as unknown as Prisma.InputJsonValue,
        registrationStatus: input.registrationStatus,
        authenticityStatus: input.authenticityStatus,
        overallState: input.overallState,
        cacheStatus: input.cacheStatus,
      },
      select: { id: true },
    });

    return created.id;
  } catch (err: unknown) {
    console.warn(
      '[AuditRepository] Could not persist VerificationAudit (non-fatal):',
      (err as Error)?.message || err
    );
    return null;
  }
}
