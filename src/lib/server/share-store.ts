import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { ConfirmedPackInput } from '@/domain/types';
import { OfficialCheckInput } from '@/domain/official-check';
import { CombinedVerdictResult } from '@/domain/verdict-engine';
import { prisma, isDatabaseConfigured } from '@/lib/db';
import { getCachedVerification, setCachedVerification } from './verification-cache';

export interface ReadOnlySharePayload {
  token: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string; // 30-day lifetime
  confirmedPack: {
    registrationNumber: string;
    brand: string;
    productName: string;
    manufacturer?: string;
    applicant?: string;
    category: string;
    medicineStrength?: string;
    dosageForm?: string;
    batchNumber?: string;
    expiryDate?: string;
    expiryFormatPreference?: import('@/domain/date-validation').DateFormatPreference;
    isManuallyEntered?: boolean;
    officialCheck?: OfficialCheckInput;
  };
  verdictResult: CombinedVerdictResult;
  isExpired: boolean;
}

// 30 days in milliseconds
const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SHARE_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;

export function toLegacyShareVerdict(verdict: string):
  | 'alert'
  | 'number_problem'
  | 'could_not_confirm'
  | 'registered_matches' {
  if (verdict === 'alert' || verdict === 'alert_match' || verdict === 'safety_alert') {
    return 'alert';
  }
  if (
    verdict === 'number_problem' ||
    verdict === 'registration_discrepancy' ||
    verdict === 'suspicious_discrepancy'
  ) {
    return 'number_problem';
  }
  if (verdict === 'registration_verified' || verdict === 'registry_match' || verdict === 'registered_matches') {
    return 'registered_matches';
  }
  return 'could_not_confirm';
}

type ShareDbRecord = {
  tokenHash: string;
  confirmedInputs: unknown;
  verdict: string;
  reasonCodes: unknown;
  flags: unknown;
  alertEvidence: unknown;
  engineVersion: string;
  sourceDataAsOf: Date;
  createdAt: Date;
  expiresAt: Date;
};

function shareCacheKey(tokenHash: string): string {
  return `tl:share:${tokenHash}`;
}

export function hashShareToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

function serializeConfirmedPack(confirmedPack: ConfirmedPackInput): Prisma.InputJsonValue {
  return {
    registrationNumber: confirmedPack.registrationNumber,
    brand: confirmedPack.brand,
    productName: confirmedPack.productName,
    manufacturer: confirmedPack.manufacturer,
    applicant: confirmedPack.applicant,
    category: confirmedPack.category,
    medicineStrength: confirmedPack.medicineStrength,
    dosageForm: confirmedPack.dosageForm,
    batchNumber: confirmedPack.batchNumber,
    expiryDate: confirmedPack.expiryDate,
    expiryFormatPreference: confirmedPack.expiryFormatPreference,
    isManuallyEntered: confirmedPack.isManuallyEntered,
    officialCheck: confirmedPack.officialCheck,
  } as Prisma.InputJsonValue;
}

function toPayloadFromDb(record: ShareDbRecord, token = ''): ReadOnlySharePayload {
  const confirmedPack = (record.confirmedInputs || {}) as ReadOnlySharePayload['confirmedPack'];
  // alertEvidence stores the full verdict payload for faithful retrieval.
  // Fall back defensively if older rows only stored alert evidence.
  const stored = record.alertEvidence;
  const legacyVerdict =
    record.verdict === 'alert'
      ? 'alert_match'
      : record.verdict === 'number_problem'
        ? 'registration_discrepancy'
        : record.verdict === 'registered_matches'
          ? 'registration_verified'
          : 'could_not_verify';
  const fullVerdict =
    stored &&
    typeof stored === 'object' &&
    'verdict' in stored &&
    typeof stored.verdict === 'string'
      ? (stored as unknown as CombinedVerdictResult)
      : {
          verdict: legacyVerdict,
          displayLabel:
            legacyVerdict === 'alert_match'
              ? 'Matches a NAFDAC alert'
              : legacyVerdict === 'registration_discrepancy'
                ? 'Number problem'
                : legacyVerdict === 'registration_verified'
                  ? 'Registered and matches'
                  : 'Could not confirm',
          reasonCode: Array.isArray(record.reasonCodes)
            ? String(record.reasonCodes[0] || 'UNKNOWN')
            : 'UNKNOWN',
          summary: 'Saved verification result',
          explanation: 'This saved verification result was retrieved from storage.',
          flags: Array.isArray(record.flags) ? (record.flags as string[]) : [],
          mandatoryCaveat: legacyVerdict === 'registration_verified',
          decisionEngineVersion: record.engineVersion,
          } as unknown as CombinedVerdictResult;

  return {
    token,
    tokenHash: record.tokenHash,
    createdAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt.toISOString(),
    confirmedPack,
    verdictResult: fullVerdict,
    isExpired: Date.now() > record.expiresAt.getTime(),
  };
}

async function persistShareRecord(payload: ReadOnlySharePayload): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;
  await prisma.shareRecord.create({
    data: {
      tokenHash: payload.tokenHash,
      confirmedInputs: serializeConfirmedPack(payload.confirmedPack as ConfirmedPackInput),
      verdict: toLegacyShareVerdict(payload.verdictResult.verdict),
      reasonCodes: (payload.verdictResult.discrepancies || [payload.verdictResult.reasonCode]) as Prisma.InputJsonValue,
      flags: (payload.verdictResult.flags || []) as Prisma.InputJsonValue,
      alertEvidence: payload.verdictResult as unknown as Prisma.InputJsonValue,
      engineVersion: payload.verdictResult.decisionEngineVersion || 'v1.0.0-deterministic',
      sourceDataAsOf: payload.verdictResult.sourceMetadata?.lastVerifiedAt
        ? new Date(payload.verdictResult.sourceMetadata.lastVerifiedAt)
        : new Date(payload.createdAt),
      createdAt: new Date(payload.createdAt),
      expiresAt: new Date(payload.expiresAt),
    },
  });
  return true;
}

export async function createShareRecord(
  confirmedPack: ConfirmedPackInput,
  verdictResult: CombinedVerdictResult
): Promise<ReadOnlySharePayload> {
  const token = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashShareToken(token);
  const now = Date.now();
  const payload: ReadOnlySharePayload = {
    token,
    tokenHash,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SHARE_TTL_MS).toISOString(),
    confirmedPack: {
      registrationNumber: confirmedPack.registrationNumber,
      brand: confirmedPack.brand,
      productName: confirmedPack.productName,
      manufacturer: confirmedPack.manufacturer,
      applicant: confirmedPack.applicant,
      category: confirmedPack.category,
      medicineStrength: confirmedPack.medicineStrength,
      dosageForm: confirmedPack.dosageForm,
      batchNumber: confirmedPack.batchNumber,
      expiryDate: confirmedPack.expiryDate,
      expiryFormatPreference: confirmedPack.expiryFormatPreference,
      isManuallyEntered: confirmedPack.isManuallyEntered,
      officialCheck: confirmedPack.officialCheck,
    },
    verdictResult,
    isExpired: false,
  };

  let databaseSaved = false;
  try {
    databaseSaved = await persistShareRecord(payload);
  } catch {
    // Redis can provide durable fallback storage when PostgreSQL is unavailable.
  }
  const redisSaved = await setCachedVerification(
    shareCacheKey(tokenHash),
    payload,
    SHARE_CACHE_TTL_SECONDS
  );
  if (process.env.NODE_ENV === 'production' && !databaseSaved && !redisSaved) {
    throw new Error('SHARE_STORAGE_UNAVAILABLE');
  }
  return payload;
}

export async function getShareRecordByToken(token: string): Promise<ReadOnlySharePayload | null> {
  const tokenHash = hashShareToken(token);
  const cached = await getCachedVerification<ReadOnlySharePayload>(shareCacheKey(tokenHash));
  if (
    cached.hit &&
    cached.value &&
    (process.env.NODE_ENV !== 'production' || cached.persistent)
  ) {
    if (Date.now() > new Date(cached.value.expiresAt).getTime()) return null;
    return { ...cached.value, token, isExpired: false };
  }

  if (!isDatabaseConfigured()) return null;
  const record = await prisma.shareRecord.findUnique({ where: { tokenHash } });
  if (!record) return null;
  if (Date.now() > record.expiresAt.getTime()) return null;
  const payload = toPayloadFromDb(record as unknown as ShareDbRecord, token);
  await setCachedVerification(shareCacheKey(tokenHash), payload, SHARE_CACHE_TTL_SECONDS);
  return payload;
}
