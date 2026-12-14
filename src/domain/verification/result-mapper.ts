import {
  AggregatedVerificationEvidence,
  RegistrationProviderResult,
  VerifiedProductRecord,
} from '../providers/types';
import { CombinedVerdictResult } from '../verdict-engine';
import {
  evaluateBatchAndExpiryObservation,
  evaluatePackagingConsistency,
} from './consistency';
import {
  AuthenticityVerificationState,
  BatchAndExpiryObservation,
  ExtractedVerificationAttributes,
  OverallVerificationState,
  PackagingConsistencyItem,
  RegistryVerificationState,
  SourceConsultedRecord,
} from './types';

export interface StructuredVerificationSummary {
  registrationStatus: RegistryVerificationState;
  authenticityStatus: AuthenticityVerificationState;
  overallState: OverallVerificationState;
  cacheStatus: 'hit' | 'miss' | 'partial' | 'none';
  consistencyChecks: PackagingConsistencyItem[];
  batchExpiryObservation: BatchAndExpiryObservation;
  sourcesConsulted: SourceConsultedRecord[];
}

function mapRegOutcome(
  res: RegistrationProviderResult
): SourceConsultedRecord['outcome'] {
  if (res.status === 'matched') {
    if (res.record?.isExpired || res.record?.status === 'inactive') {
      return 'expired';
    }
    return 'matched';
  }
  if (res.status === 'not_found') return 'not_found';
  return 'unavailable';
}

/**
 * Deterministically maps provider results, packaging consistency checks,
 * and verdict engine outcomes into the strictly typed verification states
 * keeping registration status separate from physical authenticity.
 */
export function buildStructuredVerificationSummary(
  extracted: ExtractedVerificationAttributes,
  evidence: AggregatedVerificationEvidence,
  verdict: CombinedVerdictResult,
  allRegistrationResults: RegistrationProviderResult[] = []
): StructuredVerificationSummary {
  const sourcesConsulted: SourceConsultedRecord[] = [];

  const regList =
    allRegistrationResults.length > 0
      ? allRegistrationResults
      : evidence.registrationResult
        ? [evidence.registrationResult]
        : [];

  for (const r of regList) {
    const sourceUrl =
      r.record?.sourceUrl ||
      (r.providerId.includes('greenbook')
        ? 'https://greenbook.nafdac.gov.ng/'
        : r.providerId.includes('irims')
          ? 'https://services.nafdac.gov.ng/'
          : 'https://nafdac.gov.ng/');
    sourcesConsulted.push({
      sourceId: r.providerId,
      sourceName: r.providerName,
      sourceUrl,
      availabilityStatus:
        r.status === 'unavailable' || r.status === 'error'
          ? 'unavailable'
          : r.cached
            ? 'cached'
            : 'available',
      outcome: mapRegOutcome(r),
      checkedAt: r.checkedAt,
      latencyMs: r.latencyMs,
      cached: Boolean(r.cached),
      cacheExpiresAt: r.cacheExpiresAt,
      recordReference: r.record?.registrationNumber,
      errorMessage: r.errorMessage,
    });
  }

  if (evidence.alertResult) {
    const ar = evidence.alertResult;
    sourcesConsulted.push({
      sourceId: ar.providerId,
      sourceName: ar.providerName,
      sourceUrl:
        ar.matchedAlert?.officialSourceUrl || 'https://nafdac.gov.ng/category/recalls-and-alerts/',
      availabilityStatus: ar.status === 'error' || ar.status === 'unavailable' ? 'unavailable' : 'available',
      outcome:
        ar.status === 'alert_found'
          ? 'matched'
          : ar.status === 'brand_advisory_only'
            ? 'advisory'
            : ar.status === 'no_alert'
              ? 'not_found'
              : 'unavailable',
      checkedAt: ar.checkedAt,
      latencyMs: ar.latencyMs,
      cached: false,
      recordReference: ar.matchedAlert?.alertNumber,
      errorMessage: ar.errorMessage,
    });
  }

  if (evidence.traceabilityResult) {
    const tr = evidence.traceabilityResult;
    sourcesConsulted.push({
      sourceId: tr.providerId,
      sourceName: tr.providerName,
      sourceUrl: 'https://gs1ng.org/',
      availabilityStatus:
        tr.status === 'unavailable'
          ? 'not_configured'
          : tr.status === 'structure_valid' || tr.status === 'parsed_only'
            ? 'available'
            : 'available',
      outcome:
        tr.status === 'verified_traceable' || tr.status === 'gtin_registered'
          ? 'matched'
          : tr.status === 'structure_valid' || tr.status === 'parsed_only'
            ? 'parsed_only'
            : 'unavailable',
      checkedAt: tr.checkedAt,
      latencyMs: tr.latencyMs,
      cached: false,
      recordReference: tr.parsedData?.gtin,
      errorMessage: tr.errorMessage,
    });
  }

  if (evidence.authenticationResult) {
    const auth = evidence.authenticationResult;
    sourcesConsulted.push({
      sourceId: auth.providerId,
      sourceName: auth.providerName,
      sourceUrl: 'https://nafdac.gov.ng/our-services/pharmacovigilance-post-market-surveillance/mobile-authentication-service-mas/',
      availabilityStatus:
        auth.status === 'authenticated' || auth.status === 'already_verified'
          ? 'available'
          : auth.status === 'unsupported_provider' || auth.status === 'provider_unknown'
            ? 'not_configured'
            : 'unavailable',
      outcome:
        auth.status === 'authenticated'
          ? 'matched'
          : auth.status === 'already_verified' || auth.status === 'invalid_code'
            ? 'mismatch'
            : 'unavailable',
      checkedAt: auth.checkedAt,
      latencyMs: auth.latencyMs,
      cached: false,
      errorMessage: auth.errorMessage,
    });
  }

  // Evaluate packaging consistency against matched official record + other official records
  const matchedRecords: VerifiedProductRecord[] = regList
    .filter((r) => r.status === 'matched' && r.record)
    .map((r) => r.record!);

  const primaryOfficial = evidence.registrationResult?.record || matchedRecords[0];
  const consistency = primaryOfficial
    ? evaluatePackagingConsistency(extracted, primaryOfficial, matchedRecords)
    : { checks: [], hasCriticalMismatch: false, mismatchDetails: [] };

  const batchExpiryObservation = evaluateBatchAndExpiryObservation(extracted);

  // Determine Registration Status cleanly
  let registrationStatus: RegistryVerificationState;
  const hasRegNumber = Boolean(extracted.registrationNumber?.trim());
  const hasNameOrBrand = Boolean(extracted.productName?.trim() || extracted.brand?.trim());

  if (!hasRegNumber && !hasNameOrBrand) {
    registrationStatus = 'INSUFFICIENT_INFORMATION';
  } else if (
    primaryOfficial &&
    (primaryOfficial.isExpired || primaryOfficial.status === 'inactive')
  ) {
    registrationStatus = 'EXPIRED_REGISTRATION';
  } else if (
    verdict.verdict === 'registration_discrepancy' ||
    verdict.verdict === 'suspicious_discrepancy' ||
    consistency.hasCriticalMismatch
  ) {
    registrationStatus = 'REGISTRATION_MISMATCH';
  } else if (
    verdict.verdict === 'registry_match' ||
    verdict.verdict === 'registration_verified' ||
    ((verdict.verdict === 'safety_alert' || verdict.verdict === 'alert_match') &&
      primaryOfficial &&
      hasRegNumber &&
      !consistency.hasCriticalMismatch)
  ) {
    registrationStatus = 'REGISTERED';
  } else if (verdict.verdict === 'service_unavailable') {
    registrationStatus = 'SOURCE_UNAVAILABLE';
  } else if (
    regList.length > 0 &&
    regList.every((r) => r.status === 'not_found')
  ) {
    registrationStatus = 'NOT_FOUND';
  } else if (!hasRegNumber) {
    registrationStatus = 'INSUFFICIENT_INFORMATION';
  } else if (
    regList.length > 0 &&
    regList.every((r) => r.status === 'unavailable' || r.status === 'error')
  ) {
    registrationStatus = 'SOURCE_UNAVAILABLE';
  } else {
    registrationStatus = 'NOT_FOUND';
  }

  // Determine Independent Physical Authenticity Status (strictly separated from Registration!)
  let authenticityStatus: AuthenticityVerificationState = 'AUTHENTICITY_UNCONFIRMED';
  if (
    evidence.authenticationResult?.status === 'authenticated' ||
    evidence.traceabilityResult?.status === 'verified_traceable'
  ) {
    authenticityStatus = 'AUTHENTICITY_CONFIRMED';
  } else if (
    verdict.verdict === 'alert_match' ||
    verdict.verdict === 'safety_alert' ||
    evidence.authenticationResult?.status === 'already_verified' ||
    registrationStatus === 'REGISTRATION_MISMATCH' ||
    consistency.checks.some((c) => c.field === 'cross_source_conflict')
  ) {
    authenticityStatus = 'SUSPICIOUS';
  }

  const overallState: OverallVerificationState =
    authenticityStatus === 'AUTHENTICITY_CONFIRMED'
      ? 'AUTHENTICITY_CONFIRMED'
      : authenticityStatus === 'SUSPICIOUS'
        ? registrationStatus === 'REGISTRATION_MISMATCH'
          ? 'REGISTRATION_MISMATCH'
          : 'SUSPICIOUS'
        : registrationStatus;

  const cacheHits = sourcesConsulted.filter((s) => s.cached).length;
  const cacheStatus: StructuredVerificationSummary['cacheStatus'] =
    sourcesConsulted.length === 0
      ? 'none'
      : cacheHits === sourcesConsulted.length
        ? 'hit'
        : cacheHits > 0
          ? 'partial'
          : 'miss';

  return {
    registrationStatus,
    authenticityStatus,
    overallState,
    cacheStatus,
    consistencyChecks: consistency.checks,
    batchExpiryObservation,
    sourcesConsulted,
  };
}
