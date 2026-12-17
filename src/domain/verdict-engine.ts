import {
  ConfirmedPackInput,
  FlagCode,
  MatchedAlertEvidence,
  RegistryRecordEvidence,
  VerdictResult as V4VerdictResult,
  V4_VERDICT_DEFINITIONS,
  MANDATORY_COPIED_NUMBER_CAVEAT,
  EvidenceReference,
  VerdictCode,
} from './types';
import {
  VerdictNumber,
  VERDICT_DEFINITIONS as LEGACY_VERDICT_DEFINITIONS,
  VERDICTS_BY_CODE,
  LegacyVerdictDefinition,
} from './verdict-types';
import { normalizeRegistrationNumber, normalizeText } from './normalization';
import { validateRegistrationNumber } from './registration-validation';
import { evaluateDateStatus, parsePackDate } from './date-validation';
import { evaluateRecordCompleteness } from './record-completeness';
import { evaluateSourceCoverage } from './source-coverage';
import { matchIdentity } from './identity-matching';
import { compareMedicineStrengths } from './strength-matching';
import { REASON_CODES } from './reason-codes';
import { validateEvidenceFreshness } from './evidence-validation';
import { validateAlertProvenance } from './alert-provenance';
import { validateRegistryRecordProvenance } from './registry-provenance';
import {
  OfficialCheckInput,
  formatUserEnteredEvidenceLabel,
} from './official-check';
import {
  doesRegisterMatchCategory,
  getOfficialRegisterForCategory,
} from '@/data/officialSources';
import {
  PackAuthenticationResult,
  TraceabilityProviderResult,
} from './providers/types';

export const DECISION_ENGINE_VERSION = '4.0.0-deterministic';
export const MATCHING_RULE_VERSION = '2026.11.24-consumer-v4.1';

export interface CombinedVerdictResult extends Omit<V4VerdictResult, 'verdictDefinition'> {
  verdictNumber: VerdictNumber;
  verdictDefinition: LegacyVerdictDefinition;
  summary: string;
}

export type VerdictEngineResult = CombinedVerdictResult;

export interface VerdictEvaluationOptions {
  isBrandOnlyAlert?: boolean;
  referenceNow?: Date;
  lookupFailedOrTimedOut?: boolean;
  authenticationResult?: PackAuthenticationResult;
  traceabilityResult?: TraceabilityProviderResult;
  allowAutomatedScan?: boolean;
  preferConsumerVerdicts?: boolean;
  officialCheck?: OfficialCheckInput;
}

/**
 * ============================================================
 * TRUELABEL DETERMINISTIC VERDICT ENGINE (PRD v4.0 & Consumer Overhaul)
 * Pure TypeScript business logic for statutory packaging comparison.
 * Evaluates rules in strict numerical sequence.
 * 
 * Strict Priority Order:
 * 1. Priority 1: Unique pack authentication confirmed (authentication_confirmed)
 * 2. Priority 2: Matches a NAFDAC alert (alert_match / safety_alert)
 * 3. Priority 3: Registration details don't match (registration_discrepancy / suspicious_discrepancy)
 * 4. Priority 4: Service temporarily unavailable (service_unavailable / could_not_confirm)
 * 5. Priority 5: Could not verify from available records (could_not_confirm / could_not_verify)
 * 6. Priority 6: Registry details match (registry_match / registration_verified)
 * ============================================================
 */
export function evaluateVerdict(
  input: ConfirmedPackInput,
  alertMatch: MatchedAlertEvidence | null,
  registryRecord: RegistryRecordEvidence | null,
  options?: VerdictEvaluationOptions
): CombinedVerdictResult {
  const referenceNow = options?.referenceNow || new Date();
  const result = evaluateVerdictInternal(input, alertMatch, registryRecord, options);
  if (options?.authenticationResult?.notice) {
    result.authenticationNotice = options.authenticationResult.notice;
  }
  if (input.expiryDate && input.expiryDate.trim().length > 0) {
    const parsedExpiry = parsePackDate(input.expiryDate, {
      referenceNow,
      dateFormatPreference: input.expiryFormatPreference,
    });
    const evalExpiry = evaluateDateStatus(
      input.expiryDate,
      input.manufactureDate,
      referenceNow,
      { expiryFormatPreference: input.expiryFormatPreference }
    );
    result.expiryEvaluation = {
      isExpired: evalExpiry.isExpired,
      isAmbiguous: evalExpiry.isAmbiguous,
      parsedIso: evalExpiry.expiryDateParsed ? evalExpiry.expiryDateParsed.toISOString() : undefined,
      humanReadableExpiry: evalExpiry.humanReadableExpiry,
      chosenFormat: parsedExpiry.chosenFormat,
      ambiguityQuestion: evalExpiry.ambiguityQuestion,
      recommendedFormat: evalExpiry.recommendedFormat,
      recommendedLabel: evalExpiry.recommendedLabel,
      alternativeReadings: evalExpiry.alternativeReadings?.map((r) => ({
        format: r.format,
        label: r.label,
        iso: r.date.toISOString(),
        isExpired: r.date.getTime() < referenceNow.getTime(),
        isInLikelyWindow: r.isInLikelyWindow,
      })),
      serverReferenceDateIso: evalExpiry.serverReferenceDateIso,
    };
  }
  return result;
}

function evaluateVerdictInternal(
  input: ConfirmedPackInput,
  alertMatch: MatchedAlertEvidence | null,
  registryRecord: RegistryRecordEvidence | null,
  options?: VerdictEvaluationOptions
): CombinedVerdictResult {
  const flags: string[] = [];
  const discrepancies: string[] = [];
  const evidenceRefs: EvidenceReference[] = [];

  const now = options?.referenceNow || new Date();
  const preferConsumer = Boolean(options?.preferConsumerVerdicts);

  // 1. Evaluate Date and Freshness
  const dateEval = evaluateDateStatus(input.expiryDate, input.manufactureDate, now, {
    expiryFormatPreference: input.expiryFormatPreference,
  });
  dateEval.flags.forEach((f) => {
    if (!flags.includes(f)) flags.push(f);
  });

  if (options?.isBrandOnlyAlert && !flags.includes('ALERT_ON_BRAND')) {
    flags.push('ALERT_ON_BRAND');
    flags.push('ALERT_ON_BRAND_ONLY');
  }

  // Gate checks tracking
  const gateChecks: V4VerdictResult['gateChecks'] = {
    numberConfirmed: Boolean(
      normalizeRegistrationNumber(input.registrationNumber) &&
        (input.isNumberConfirmedByUser || options?.allowAutomatedScan)
    ),
    identityConfirmed: Boolean(input.isIdentityConfirmedByUser || options?.allowAutomatedScan),
    activeRecordFound: false,
    brandMatches: false,
    noAlertApplies: true,
    categoryApprovedForPositive: input.category !== 'household',
    strengthConfirmedIfMedicine:
      input.category !== 'medicine' ||
      Boolean(input.isStrengthConfirmedByUser || options?.allowAutomatedScan),
    recordComplete: false,
    sourceFresh: true,
    registrationNumberMatches: false,
  };

  // Add evidence references
  if (options?.authenticationResult) {
    if (options.authenticationResult.status === 'authenticated') {
      evidenceRefs.push({
        type: 'authentication',
        sourceName: options.authenticationResult.providerName,
        retrievedAt: options.authenticationResult.checkedAt,
        lastVerifiedAt: options.authenticationResult.checkedAt,
        checkedItem: 'Security scratch PIN / unique pack identifier',
        finding: options.authenticationResult.message,
      });
    } else if (
      options.authenticationResult.status === 'unsupported_provider' ||
      options.authenticationResult.status === 'provider_unknown'
    ) {
      evidenceRefs.push({
        type: 'authentication',
        sourceName: options.authenticationResult.providerName,
        retrievedAt: options.authenticationResult.checkedAt,
        lastVerifiedAt: options.authenticationResult.checkedAt,
        checkedItem: 'Security scratch PIN / unique pack identifier',
        finding: options.authenticationResult.message,
      });
    }
  }

  if (options?.traceabilityResult && options.traceabilityResult.parsedData?.gtin) {
    const traceStatus = options.traceabilityResult.status;
    const findingDesc =
      options.traceabilityResult.message ||
      (traceStatus === 'structure_valid' || traceStatus === 'parsed_only'
        ? 'Local GS1 barcode syntax valid (unverified serialization; requires GS1 Nigeria integration).'
        : `Traceability status: ${traceStatus}`);

    evidenceRefs.push({
      type: 'traceability',
      sourceName: options.traceabilityResult.providerName,
      retrievedAt: options.traceabilityResult.checkedAt,
      lastVerifiedAt: options.traceabilityResult.checkedAt,
      checkedItem: `GS1 GTIN: ${options.traceabilityResult.parsedData.gtin}`,
      finding: findingDesc,
    });
  }

  if (alertMatch) {
    evidenceRefs.push({
      type: 'alert',
      sourceName: `NAFDAC Public Alert ${alertMatch.alertNumber}`,
      sourceUrl: alertMatch.officialSourceUrl,
      retrievedAt: alertMatch.retrievedAt || now.toISOString(),
      lastVerifiedAt: alertMatch.lastReviewDate || now.toISOString(),
      checkedItem: alertMatch.matchedField === 'batch_number' ? 'Batch number' : 'Pack name',
      finding: `Matches affected recall bulletin (${alertMatch.matchedValue})`,
    });
  }

  if (registryRecord) {
    gateChecks.activeRecordFound = registryRecord.status === 'active';
    const statusDescription =
      registryRecord.status === 'ongoing_renewal'
        ? 'ongoing renewal (renewal in progress)'
        : registryRecord.status;
    evidenceRefs.push({
      type: 'registry',
      sourceName: registryRecord.sourceName || 'Official NAFDAC Statutory Record',
      sourceUrl: registryRecord.sourceUrl,
      retrievedAt: registryRecord.retrievedAt || now.toISOString(),
      lastVerifiedAt: registryRecord.lastVerifiedAt || now.toISOString(),
      checkedItem: 'Registration number & identity',
      finding: `Record status: ${statusDescription}; registered to ${registryRecord.brand || registryRecord.applicant || registryRecord.productName}`,
    });
  }

  const sourceMetadata = {
    sourceName: registryRecord?.sourceName || 'Official Statutory Reference Records',
    sourceCoverage: registryRecord?.sourceCoverage || 'partial',
    recordCompleteness: registryRecord?.recordCompleteness || 'complete',
    lastVerifiedAt: registryRecord?.lastVerifiedAt || now.toISOString(),
    isStale: false,
  };

  // ────────────────────────────────────────────────────────────
  // RULE 0 (Top Priority): Unique Pack Authentication Confirmed
  // If a valid scratch PIN / MAS code was verified by the provider
  // ────────────────────────────────────────────────────────────
  if (options?.authenticationResult?.status === 'authenticated') {
    const summary = 'The unique packaging security code was verified by the authorized authentication service. Pack security code confirmed.';
    const vCode: VerdictCode = preferConsumer ? 'authentication_confirmed' : 'authentication_confirmed';

    return {
      verdict: vCode,
      verdictNumber: 5,
      verdictDefinition: VERDICTS_BY_CODE['authentication_confirmed'] ?? LEGACY_VERDICT_DEFINITIONS[5],
      displayLabel: V4_VERDICT_DEFINITIONS.authentication_confirmed.displayLabel,
      reasonCode: 'AUTHENTICATION_PIN_CONFIRMED',
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      matchedAlert: alertMatch || undefined,
      registryRecord: registryRecord || undefined,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction:
        'The pack security code was successfully verified. Always inspect packaging seals and tamper bands for signs of physical interference.',
      gateChecks,
    };
  }

  // ────────────────────────────────────────────────────────────
  // RULE 1 (Priority 1): Matches a NAFDAC alert -> 'alert_match' / 'safety_alert'
  // Triggered ONLY by exact batch number or exact affected-pack name.
  // ────────────────────────────────────────────────────────────
  if (alertMatch) {
    const isProductionEnv = process.env.NODE_ENV === 'production';
    const provenanceValidation = validateAlertProvenance({
      alertNumber: alertMatch.alertNumber,
      title: alertMatch.title,
      sourceUrl: alertMatch.sourceUrl,
      officialSourceUrl: alertMatch.officialSourceUrl,
      retrievedAt: alertMatch.retrievedAt,
      lastReviewDate: alertMatch.lastReviewDate,
      verifiedAt: alertMatch.verifiedAt,
      verifiedBy: alertMatch.verifiedBy,
      evidenceClassification: alertMatch.evidenceClassification,
      isSyntheticFixture: alertMatch.isSyntheticFixture,
      isProductionEligible: alertMatch.isProductionEligible,
      matchedField: alertMatch.matchedField,
      matchedValue: alertMatch.matchedValue,
    });

    const isAlertProductionEligible = !isProductionEnv || provenanceValidation.isValid;

    if (
      isAlertProductionEligible &&
      (alertMatch.matchedField === 'batch_number' ||
        alertMatch.matchedField === 'affected_pack_name')
    ) {
      gateChecks.noAlertApplies = false;
      flags.push('ALERT_MATCHED');
      const reasonCode =
        alertMatch.matchedField === 'batch_number'
          ? REASON_CODES.ALERT_BATCH_EXACT_MATCH
          : REASON_CODES.ALERT_AFFECTED_PACK_NAME_MATCH;

      const summary = `A specific public NAFDAC recall notice (${alertMatch.alertNumber}) explicitly identifies this product batch or packaging description. Do not consume or distribute this pack.`;
      const vCode: VerdictCode = preferConsumer ? 'safety_alert' : 'alert_match';

      return {
        verdict: vCode,
        verdictNumber: 2,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[2],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.safety_alert.displayLabel
          : V4_VERDICT_DEFINITIONS.alert_match.displayLabel,
        reasonCode,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        evidenceReferences: evidenceRefs,
        matchedAlert: alertMatch,
        registryRecord: registryRecord || undefined,
        discrepancies,
        flags: flags as FlagCode[],
        sourceMetadata,
        matchingRuleVersion: MATCHING_RULE_VERSION,
        decisionEngineVersion: DECISION_ENGINE_VERSION,
        nextRecommendedAction:
          'Do not use this product. Safely isolate the pack and report it directly to NAFDAC using the official recall reporting channel.',
        gateChecks,
      };
    }

    if (isAlertProductionEligible && alertMatch.matchedField === 'brand_only') {
      flags.push('ALERT_ON_BRAND_ONLY');
      flags.push('ALERT_ON_BRAND');
    }
  }

  // ────────────────────────────────────────────────────────────
  // RULE 2 (Priority 2): Registration details don't match -> 'registration_discrepancy' / 'suspicious_discrepancy'
  // ────────────────────────────────────────────────────────────

  // Missing pack registration number check
  const normPackNum = normalizeRegistrationNumber(input.registrationNumber);
  if (!normPackNum) {
    gateChecks.numberConfirmed = false;
    gateChecks.registrationNumberMatches = false;

    if (registryRecord) {
      const summary = preferConsumer
        ? `A matching official reference record was found for "${registryRecord.brand ? registryRecord.brand + ' ' : ''}${registryRecord.productName}". However, because no registration number from your packaging was provided, documentary comparison could not be completed. Check the printed NAFDAC number on your pack to confirm.`
        : `A matching statutory reference record was found for "${registryRecord.brand ? registryRecord.brand + ' ' : ''}${registryRecord.productName}". The printed pack registration number was not provided for documentary comparison.`;

      return {
        verdict: preferConsumer ? 'could_not_verify' : 'could_not_confirm',
        verdictNumber: 4,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
          : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
        reasonCode: REASON_CODES.UNCONFIRMED_CRITICAL_FIELD_MISSING,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        evidenceReferences: evidenceRefs,
        registryRecord,
        discrepancies,
        flags: flags as FlagCode[],
        sourceMetadata,
        matchingRuleVersion: MATCHING_RULE_VERSION,
        decisionEngineVersion: DECISION_ENGINE_VERSION,
        nextRecommendedAction:
          'Inspect the physical pack for a printed NAFDAC registration number and enter it to complete the verification comparison.',
        gateChecks,
      };
    } else {
      const summary = preferConsumer
        ? 'No registration number from your packaging was provided to compare against official records. Please provide the printed NAFDAC registration number.'
        : 'Registration number was not provided for statutory verification.';

      return {
        verdict: preferConsumer ? 'could_not_verify' : 'could_not_confirm',
        verdictNumber: 4,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
          : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
        reasonCode: REASON_CODES.UNCONFIRMED_CRITICAL_FIELD_MISSING,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        evidenceReferences: evidenceRefs,
        discrepancies,
        flags: flags as FlagCode[],
        sourceMetadata,
        matchingRuleVersion: MATCHING_RULE_VERSION,
        decisionEngineVersion: DECISION_ENGINE_VERSION,
        nextRecommendedAction:
          'Inspect the physical pack for a printed NAFDAC registration number and enter it to run the verification comparison.',
        gateChecks,
      };
    }
  }

  // Format check on registration number
  const regValidation = validateRegistrationNumber(input.registrationNumber, input.category);
  if (!regValidation.isValid) {
    discrepancies.push(`Registration number format issue: ${regValidation.error}`);
    const summary = `The registration number printed on the pack ("${input.registrationNumber}") is malformed or invalid for statutory registration records.`;
    const vCode: VerdictCode = preferConsumer ? 'suspicious_discrepancy' : 'registration_discrepancy';

    return {
      verdict: vCode,
      verdictNumber: 3,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[3],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.suspicious_discrepancy.displayLabel
        : V4_VERDICT_DEFINITIONS.registration_discrepancy.displayLabel,
      reasonCode: REASON_CODES.DISCREPANCY_REGISTRATION_NUMBER_MALFORMED,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction:
        'Inspect the physical pack to confirm whether the registration number was typed or read accurately. Check official NAFDAC portals for registration status.',
      gateChecks,
    };
  }

  let recordedIdentityCheck: ReturnType<typeof matchIdentity> | null = null;

  if (registryRecord) {
    // 2A. Registration number mismatch against found record (Scenario C: wrong pack number provided)
    const normRecNum = normalizeRegistrationNumber(registryRecord.registrationNumber);
    if (normPackNum && normRecNum && normPackNum !== normRecNum) {
      gateChecks.registrationNumberMatches = false;
      discrepancies.push(
        `Registration number mismatch: Pack displays "${input.registrationNumber}", but official record for "${registryRecord.brand ? registryRecord.brand + ' ' : ''}${registryRecord.productName}" is registered under "${registryRecord.registrationNumber}".`
      );
      const summary = `Registration number ${input.registrationNumber} does not match the official registration number (${registryRecord.registrationNumber}) on record for "${registryRecord.brand ? registryRecord.brand + ' ' : ''}${registryRecord.productName}".`;
      const vCode: VerdictCode = preferConsumer ? 'suspicious_discrepancy' : 'registration_discrepancy';

      return {
        verdict: vCode,
        verdictNumber: 3,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[3],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.suspicious_discrepancy.displayLabel
          : V4_VERDICT_DEFINITIONS.registration_discrepancy.displayLabel,
        reasonCode: REASON_CODES.DISCREPANCY_NUMBER_BELONGS_TO_OTHER_PRODUCT,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        evidenceReferences: evidenceRefs,
        registryRecord,
        discrepancies,
        flags: flags as FlagCode[],
        sourceMetadata,
        matchingRuleVersion: MATCHING_RULE_VERSION,
        decisionEngineVersion: DECISION_ENGINE_VERSION,
        nextRecommendedAction:
          'Inspect the physical pack carefully. The printed registration number does not match official records for this product.',
        gateChecks,
      };
    }
    // 2A. Record explicitly inactive or expired in official source
    if (registryRecord.status === 'inactive' || registryRecord.isExpired) {
      discrepancies.push('The registered record is explicitly listed as inactive or expired.');
      const summary = `Registration number ${input.registrationNumber} exists in statutory records but is marked inactive, lapsed, or expired.`;
      const vCode: VerdictCode = preferConsumer ? 'suspicious_discrepancy' : 'registration_discrepancy';

      return {
        verdict: vCode,
        verdictNumber: 3,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[3],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.suspicious_discrepancy.displayLabel
          : V4_VERDICT_DEFINITIONS.registration_discrepancy.displayLabel,
        reasonCode: REASON_CODES.DISCREPANCY_RECORD_INACTIVE_OR_EXPIRED,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        evidenceReferences: evidenceRefs,
        registryRecord,
        discrepancies,
        flags: flags as FlagCode[],
        sourceMetadata,
        matchingRuleVersion: MATCHING_RULE_VERSION,
        decisionEngineVersion: DECISION_ENGINE_VERSION,
        nextRecommendedAction:
          'Contact the manufacturer or verify with NAFDAC whether the marketing authorization for this product has been renewed.',
        gateChecks,
      };
    }

    // 2B. Number belongs to a different product, brand, physical manufacturer, or applicant
    const identityCheck = matchIdentity(
      input.brand,
      input.productName,
      input.manufacturer,
      registryRecord.brand,
      registryRecord.productName,
      registryRecord.manufacturer,
      {
        packRegistrationNumber: input.registrationNumber,
        recordRegistrationNumber: registryRecord.registrationNumber,
        packApplicant: input.applicant,
        recordApplicant: registryRecord.applicant,
      }
    );
    recordedIdentityCheck = identityCheck;

    if (identityCheck.isLookalikeName && !flags.includes('LOOKALIKE_NAME')) {
      flags.push('LOOKALIKE_NAME');
    }

    if (identityCheck.isMaterialMismatch) {
      const isProductionEnv = process.env.NODE_ENV === 'production';
      const isRecordVerifiedOfficial = isProductionEnv
        ? validateRegistryRecordProvenance({
            registrationNumber: registryRecord.registrationNumber,
            productName: registryRecord.productName,
            brand: registryRecord.brand,
            manufacturer: registryRecord.manufacturer,
            applicant: registryRecord.applicant,
            sourceUrl: registryRecord.sourceUrl,
            retrievedAt: registryRecord.retrievedAt,
            lastVerifiedAt: registryRecord.lastVerifiedAt,
            verifiedAt: registryRecord.verifiedAt,
            verifiedBy: registryRecord.verifiedBy,
            evidenceClassification: registryRecord.evidenceClassification,
            isProductionEligible: registryRecord.isProductionEligible,
            fieldProvenance: registryRecord.fieldProvenance,
          }).isValid
        : registryRecord.evidenceClassification !== 'historical_official_record' &&
          registryRecord.evidenceClassification !== 'unverified_record';

      if (!isRecordVerifiedOfficial) {
        flags.push('INCOMPLETE_SOURCE');
        const summary = `The statutory reference record for registration number ${input.registrationNumber} is historical or unverified and cannot independently confirm manufacturer authorization or prove a packaging discrepancy.`;
        const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

        return {
          verdict: vCode,
          verdictNumber: 4,
          verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
          displayLabel: preferConsumer
            ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
            : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
          reasonCode: REASON_CODES.UNCONFIRMED_RECORD_INCOMPLETE,
          explanation: summary,
          summary,
          mandatoryCaveat: false,
          evidenceReferences: evidenceRefs,
          registryRecord,
          discrepancies,
          flags: flags as FlagCode[],
          sourceMetadata,
          matchingRuleVersion: MATCHING_RULE_VERSION,
          decisionEngineVersion: DECISION_ENGINE_VERSION,
          nextRecommendedAction:
            'Search the official NAFDAC portal (nafdac.gov.ng) or contact regulatory authorities directly to verify registration authorization.',
          gateChecks,
        };
      }

      discrepancies.push(...identityCheck.mismatchDetails);
      const recordEntityDesc = registryRecord.manufacturer
        ? `Manufacturer: ${registryRecord.manufacturer}`
        : registryRecord.applicant
          ? `Applicant: ${registryRecord.applicant}`
          : 'Different entity';
      const recordTitle = [registryRecord.brand, registryRecord.productName].filter(Boolean).join(' ').trim();
      const packTitle = [input.brand, input.productName].filter(Boolean).join(' ').trim();
      const summary = `Registration number ${input.registrationNumber} is registered to a different product: "${recordTitle}" (${recordEntityDesc}), not "${packTitle}".`;
      const vCode: VerdictCode = preferConsumer ? 'suspicious_discrepancy' : 'registration_discrepancy';

      return {
        verdict: vCode,
        verdictNumber: 3,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[3],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.suspicious_discrepancy.displayLabel
          : V4_VERDICT_DEFINITIONS.registration_discrepancy.displayLabel,
        reasonCode: REASON_CODES.DISCREPANCY_NUMBER_BELONGS_TO_OTHER_PRODUCT,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        evidenceReferences: evidenceRefs,
        registryRecord,
        discrepancies,
        flags: flags as FlagCode[],
        sourceMetadata,
        matchingRuleVersion: MATCHING_RULE_VERSION,
        decisionEngineVersion: DECISION_ENGINE_VERSION,
        nextRecommendedAction:
          'Check packaging details carefully. If you suspect packaging misrepresentation, submit a report to regulatory authorities.',
        gateChecks,
      };
    }
  }

  // 2C. Absence from a complete source (PRD §6.2)
  if (!registryRecord && (input.isNumberConfirmedByUser || options?.allowAutomatedScan)) {
    const coverageEval = evaluateSourceCoverage(sourceMetadata.sourceCoverage);
    if (coverageEval.canSupportAbsenceDiscrepancy) {
      discrepancies.push('Registration number was not found in an exhaustive statutory database.');
      const summary = `Registration number ${input.registrationNumber} does not appear in the complete statutory registry dataset for ${input.category}.`;
      const vCode: VerdictCode = preferConsumer ? 'suspicious_discrepancy' : 'registration_discrepancy';

      return {
        verdict: vCode,
        verdictNumber: 3,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[3],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.suspicious_discrepancy.displayLabel
          : V4_VERDICT_DEFINITIONS.registration_discrepancy.displayLabel,
        reasonCode: REASON_CODES.DISCREPANCY_ABSENCE_IN_COMPLETE_REGISTRY,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        evidenceReferences: evidenceRefs,
        discrepancies,
        flags: flags as FlagCode[],
        sourceMetadata,
        matchingRuleVersion: MATCHING_RULE_VERSION,
        decisionEngineVersion: DECISION_ENGINE_VERSION,
        nextRecommendedAction:
          'Confirm that the number was typed accurately from the physical pack. If accurate, verify via official NAFDAC portals.',
        gateChecks,
      };
    }
  }

  // User-entered NAFDAC register lookup evaluation (only after Priority 0/1 alerts and missing/malformed number checks)
  const officialCheck = input.officialCheck || options?.officialCheck;
  if (!registryRecord && officialCheck) {
    return evaluateOfficialCheckInput(
      input,
      officialCheck,
      evidenceRefs,
      discrepancies,
      flags,
      sourceMetadata,
      gateChecks,
      now,
      preferConsumer
    );
  }

  // ────────────────────────────────────────────────────────────
  // RULE 3 (Priority 3/4): Service unavailable or Lookup timeout
  // ────────────────────────────────────────────────────────────
  if (options?.lookupFailedOrTimedOut) {
    const summary = preferConsumer
      ? 'The statutory database lookup service timed out or could not be reached. Documentary comparison could not be completed at this time.'
      : 'The statutory database lookup service timed out or could not be reached. Documentary comparison could not be completed.';
    const vCode: VerdictCode = preferConsumer ? 'service_unavailable' : 'could_not_confirm';

    return {
      verdict: vCode,
      verdictNumber: preferConsumer ? 6 : 4,
      verdictDefinition: (preferConsumer
        ? VERDICTS_BY_CODE['service_unavailable']
        : LEGACY_VERDICT_DEFINITIONS[4]) ?? LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.service_unavailable.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_LOOKUP_FAILED_TIMEOUT,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction: 'Retry verification in a few moments, or check the NAFDAC portal directly.',
      gateChecks,
    };
  }

  // Gate: User Confirmation Check (only strictly required when NOT in automated scan mode)
  if (!options?.allowAutomatedScan && (!input.isNumberConfirmedByUser || !input.isIdentityConfirmedByUser)) {
    const summary = 'The registration number or product identity fields were not explicitly confirmed by the user. TrueLabel never assumes unconfirmed transcription is accurate.';
    const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

    return {
      verdict: vCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_USER_NOT_CONFIRMED,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction: 'Review the extracted packaging fields and tap confirm to complete the comparison.',
      gateChecks,
    };
  }

  // Gate: Medicine strength confirmation
  if (input.category === 'medicine' && !input.isStrengthConfirmedByUser && !options?.allowAutomatedScan) {
    flags.push('MEDICINE_STRENGTH_UNCONFIRMED');
    const summary = 'Active medicine strength was not confirmed. For pharmaceutical packaging, active strength must be confirmed before positive matching.';
    const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

    return {
      verdict: vCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_USER_NOT_CONFIRMED,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction: 'Review the medicine label and confirm the printed strength on the pack.',
      gateChecks,
    };
  }

  // Gate: Category Support (Household products can NEVER receive positive matching)
  if (input.category === 'household') {
    flags.push('HOUSEHOLD_CATEGORY_LIMITED');
    const summary = 'Household cleaning, pesticide, and chemical products do not currently have an approved statutory registry dataset in TrueLabel. No public recall alerts matched this pack.';
    const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

    return {
      verdict: vCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_CATEGORY_UNSUPPORTED_FOR_POSITIVE,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction: 'Check the packaging for printed usage warnings. Verify registration directly on the NAFDAC portal.',
      gateChecks,
    };
  }

  // Gate: No Record Found in Partial Source
  if (!registryRecord) {
    flags.push('PARTIAL_SOURCE_NO_MATCH');
    const targetDesc = input.registrationNumber
      ? input.registrationNumber
      : `"${input.productName || input.brand}"`;
    const summary = preferConsumer
      ? `We could not check ${targetDesc} ourselves. Our list covers only some NAFDAC records, so this is not a sign that the product is unregistered.`
      : `No record matching number "${input.registrationNumber}" was found in our curated statutory reference dataset. Because our dataset has partial coverage, this does NOT mean the product is unregistered.`;
    const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

    return {
      verdict: vCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_NO_RECORD_FOUND_PARTIAL_SOURCE,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction: 'Search the official NAFDAC portal (nafdac.gov.ng) or NAPAMS registration database directly.',
      gateChecks,
    };
  }

  // Gate: Evidence Classification & Production Eligibility
  const isProductionEnv = process.env.NODE_ENV === 'production';
  const isRecordEligibleForPositiveMatch = isProductionEnv
    ? validateRegistryRecordProvenance({
        registrationNumber: registryRecord.registrationNumber,
        productName: registryRecord.productName,
        brand: registryRecord.brand,
        manufacturer: registryRecord.manufacturer,
        applicant: registryRecord.applicant,
        sourceUrl: registryRecord.sourceUrl,
        retrievedAt: registryRecord.retrievedAt,
        lastVerifiedAt: registryRecord.lastVerifiedAt,
        verifiedAt: registryRecord.verifiedAt,
        verifiedBy: registryRecord.verifiedBy,
        evidenceClassification: registryRecord.evidenceClassification,
        isProductionEligible: registryRecord.isProductionEligible,
        fieldProvenance: registryRecord.fieldProvenance,
      }).isValid
    : registryRecord.evidenceClassification !== 'unverified_record' &&
      registryRecord.evidenceClassification !== 'historical_official_record';

  if (!isRecordEligibleForPositiveMatch) {
    flags.push('INCOMPLETE_SOURCE');
    const summary = preferConsumer
      ? `The official reference record for ${input.registrationNumber} is awaiting regulatory verification and cannot confirm registration.`
      : `The statutory reference record for ${input.registrationNumber} is unverified, historical, or incomplete and cannot support a positive registration match.`;
    const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

    return {
      verdict: vCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_RECORD_INCOMPLETE,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      registryRecord,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction: 'Check the official NAFDAC portal to verify current authorization.',
      gateChecks,
    };
  }

  // Gate: Record Completeness
  const completeness = evaluateRecordCompleteness(registryRecord);
  gateChecks.recordComplete = completeness.isComplete;
  if (!completeness.isComplete) {
    const summary = `The available statutory record for ${input.registrationNumber} is missing required identity fields (${completeness.missingFields.join(', ')}). A positive match cannot be confirmed without complete identity provenance.`;
    const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

    return {
      verdict: vCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_RECORD_INCOMPLETE,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      registryRecord,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction: 'Inspect the NAFDAC Green Book or registration portal for exhaustive registration details.',
      gateChecks,
    };
  }

  // Gate: Evidence Freshness (90-day threshold)
  if (registryRecord.lastVerifiedAt) {
    const freshness = validateEvidenceFreshness(registryRecord.lastVerifiedAt, 'registry', now);
    gateChecks.sourceFresh = !freshness.isStale;
    if (freshness.isStale) {
      flags.push('INCOMPLETE_SOURCE');
      sourceMetadata.isStale = true;
      const summary = `The official reference record for this product was last verified on ${freshness.lastVerifiedIso} and exceeds the 90-day freshness window. Current registration status cannot be confirmed.`;
      const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

      return {
        verdict: vCode,
        verdictNumber: 4,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
          : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
        reasonCode: REASON_CODES.UNCONFIRMED_SOURCE_STALE_OR_UNAVAILABLE,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        evidenceReferences: evidenceRefs,
        registryRecord,
        discrepancies,
        flags: flags as FlagCode[],
        sourceMetadata,
        matchingRuleVersion: MATCHING_RULE_VERSION,
        decisionEngineVersion: DECISION_ENGINE_VERSION,
        nextRecommendedAction: 'Check live NAFDAC portals to confirm current authorization status.',
        gateChecks,
      };
    }
  }

  // ────────────────────────────────────────────────────────────
  // RULE 4 (Priority 4/6): High-Evidence Gate Passed -> 'registry_match' / 'registration_verified'
  // Missing pack product name must NEVER be treated as a positive match or a mismatch.
  // ────────────────────────────────────────────────────────────
  const normRecNum = normalizeRegistrationNumber(registryRecord.registrationNumber);

  if (!recordedIdentityCheck || !recordedIdentityCheck.overallIdentityMatch) {
    const recordTitle = [registryRecord.brand, registryRecord.productName].filter(Boolean).join(' ').trim();
    const missingIdentitySummary = preferConsumer
      ? `An official NAFDAC registration record was found for ${input.registrationNumber} ("${recordTitle}"), but no product name from your pack was provided to confirm that this pack matches the record.`
      : `An official statutory record was found for ${input.registrationNumber} ("${recordTitle}"), but pack product identity fields were missing so positive identity comparison could not be completed.`;
    const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

    return {
      verdict: vCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_CRITICAL_FIELD_MISSING,
      explanation: missingIdentitySummary,
      summary: missingIdentitySummary,
      mandatoryCaveat: false,
      evidenceReferences: evidenceRefs,
      registryRecord,
      discrepancies,
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction:
        'Compare the official record shown below against your physical pack, or enter the printed product name to complete the check.',
      gateChecks,
    };
  }

  if (
    normPackNum === normRecNum &&
    (registryRecord.status === 'active' || registryRecord.status === 'ongoing_renewal')
  ) {
    const isOngoingRenewal = registryRecord.status === 'ongoing_renewal';
    gateChecks.activeRecordFound = registryRecord.status === 'active';
    gateChecks.brandMatches = recordedIdentityCheck.brandMatches;
    gateChecks.registrationNumberMatches = true;
    const recordTitle = [registryRecord.brand, registryRecord.productName].filter(Boolean).join(' ').trim();
    const summary = isOngoingRenewal
      ? preferConsumer
        ? `Packaging details match the official NAFDAC registration record for ${recordTitle}, which is currently listed as Ongoing Renewal (renewal in progress — not expired, and not currently marked active).`
        : `Confirmed packaging details match the official statutory registration record for ${recordTitle}, currently listed under Ongoing Renewal (renewal in progress).`
      : preferConsumer
        ? `Packaging details correspond to an active official NAFDAC registration record for ${recordTitle}.`
        : `Confirmed packaging details correspond to an active official statutory registration record for ${recordTitle}.`;
    const vCode: VerdictCode = preferConsumer ? 'registration_verified' : 'registry_match';

    return {
      verdict: vCode,
      verdictNumber: 1,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[1],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.registration_verified.displayLabel
        : V4_VERDICT_DEFINITIONS.registry_match.displayLabel,
      reasonCode: REASON_CODES.REGISTRY_MATCH_ALL_CONDITIONS_PASSED,
      explanation: summary,
      summary,
      mandatoryCaveat: true,
      mandatoryCaveatText: MANDATORY_COPIED_NUMBER_CAVEAT,
      evidenceReferences: evidenceRefs,
      registryRecord,
      discrepancies: [],
      flags: flags as FlagCode[],
      sourceMetadata,
      matchingRuleVersion: MATCHING_RULE_VERSION,
      decisionEngineVersion: DECISION_ENGINE_VERSION,
      nextRecommendedAction:
        'Always inspect physical seals, tamper bands, and packaging quality. Remember that registration numbers can appear on copied packaging.',
      gateChecks,
    };
  }

  // Default fallback
  const fallbackSummary = 'Available evidence is insufficient to reach an unambiguous conclusion.';
  const vCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';

  return {
    verdict: vCode,
    verdictNumber: 4,
    verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
    displayLabel: preferConsumer
      ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
      : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
    reasonCode: REASON_CODES.UNCONFIRMED_IDENTITY_AMBIGUOUS,
    explanation: fallbackSummary,
    summary: fallbackSummary,
    mandatoryCaveat: false,
    evidenceReferences: evidenceRefs,
    registryRecord,
    discrepancies,
    flags: flags as FlagCode[],
    sourceMetadata,
    matchingRuleVersion: MATCHING_RULE_VERSION,
    decisionEngineVersion: DECISION_ENGINE_VERSION,
    nextRecommendedAction: 'Check the product details and compare with official NAFDAC publications.',
    gateChecks,
  };
}

function evaluateOfficialCheckInput(
  input: ConfirmedPackInput,
  oc: OfficialCheckInput,
  evidenceRefs: EvidenceReference[],
  discrepancies: string[],
  flags: string[],
  sourceMetadata: CombinedVerdictResult['sourceMetadata'],
  gateChecks: V4VerdictResult['gateChecks'],
  now: Date,
  preferConsumer: boolean
): CombinedVerdictResult {
  const evidenceLabel = formatUserEnteredEvidenceLabel(oc.enteredAt);
  const registerTitle = oc.registerSearched === 'greenbook' ? 'NAFDAC Greenbook' : 'NAFDAC NAPAMS';
  const unconfirmedCode: VerdictCode = preferConsumer ? 'could_not_verify' : 'could_not_confirm';
  const mismatchCode: VerdictCode = preferConsumer ? 'suspicious_discrepancy' : 'registration_discrepancy';
  const matchedCode: VerdictCode = preferConsumer ? 'registration_verified' : 'registry_match';

  const officialManufacturer =
    oc.registerSearched === 'napams'
      ? oc.manufacturer || oc.maker
      : oc.manufacturer;
  const officialApplicant =
    oc.registerSearched === 'greenbook'
      ? oc.applicant || oc.maker
      : oc.applicant;
  const officialEntitySummary =
    officialManufacturer || officialApplicant || oc.maker || 'Entity not entered';

  evidenceRefs.push({
    type: 'registry',
    sourceName: `${registerTitle} (user-entered)`,
    retrievedAt: oc.enteredAt,
    lastVerifiedAt: oc.enteredAt,
    checkedItem: 'Official register lookup entered by user',
    finding:
      oc.outcome === 'found'
        ? `${oc.productName || 'Unnamed'} — ${officialEntitySummary}${oc.status === 'ongoing_renewal' ? ' (Ongoing Renewal)' : ''}`
        : oc.outcome === 'not_found'
          ? 'No record found reported by user'
          : 'Result could not be read clearly',
  });

  const baseMeta = {
    evidenceReferences: evidenceRefs,
    evidenceTier: 'user_entered_official' as const,
    evidenceLabel,
    enteredAt: oc.enteredAt,
    officialCheck: oc,
    discrepancies,
    flags: flags as FlagCode[],
    sourceMetadata: {
      ...sourceMetadata,
      sourceName: registerTitle,
      lastVerifiedAt: oc.enteredAt,
    },
    matchingRuleVersion: MATCHING_RULE_VERSION,
    decisionEngineVersion: DECISION_ENGINE_VERSION,
    gateChecks,
  };

  // Guardrail: register searched must match product category
  if (!doesRegisterMatchCategory(oc.registerSearched, input.category)) {
    const summary = `Use ${input.category === 'medicine' ? 'NAFDAC Greenbook for medicines' : 'NAFDAC NAPAMS for this product category'} to check this number.`;
    return {
      ...baseMeta,
      verdict: unconfirmedCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_OFFICIAL_REGISTER_MISMATCH,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: `Open ${input.category === 'medicine' ? 'NAFDAC Greenbook' : 'NAFDAC NAPAMS'} and re-enter what it shows.`,
    };
  }

  if (oc.outcome === 'unclear') {
    const summary = 'You reported that the NAFDAC result could not be read clearly, so this number could not be confirmed.';
    return {
      ...baseMeta,
      verdict: unconfirmedCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_OFFICIAL_USER_UNCLEAR,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: 'Check the printed registration number again on the pack or retry the NAFDAC lookup later.',
    };
  }

  if (oc.outcome === 'not_found') {
    const regInfo = getOfficialRegisterForCategory(input.category);
    const coverageConfirmed = Boolean(
      regInfo && regInfo.expectedRegister === oc.registerSearched && regInfo.registerCoverageConfirmed
    );
    if (!oc.exactNumberConfirmed || !coverageConfirmed) {
      const reasonCode = !oc.exactNumberConfirmed
        ? REASON_CODES.UNCONFIRMED_USER_NOT_CONFIRMED
        : REASON_CODES.UNCONFIRMED_OFFICIAL_CATEGORY_UNCONFIRMED;
      const summary = !oc.exactNumberConfirmed
        ? 'Confirm that you typed the exact registration number shown on the pack before applying a no-record result.'
        : `You reported no record in ${registerTitle}, but public register coverage for this product category is not yet confirmed complete enough to flag a number problem automatically.`;
      return {
        ...baseMeta,
        verdict: unconfirmedCode,
        verdictNumber: 4,
        verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
        displayLabel: preferConsumer
          ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
          : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
        reasonCode,
        explanation: summary,
        summary,
        mandatoryCaveat: false,
        nextRecommendedAction: 'Check every letter and digit of the printed registration number against the pack.',
      };
    }

    const medicineHint =
      input.category === 'medicine'
        ? ' For medicines, also search the Greenbook.'
        : '';
    const summary = `You reported that NAFDAC's register showed no record for this number. Check that the number was typed exactly.${medicineHint}`;
    discrepancies.push(`User-reported no record in ${registerTitle} for "${input.registrationNumber}".`);

    return {
      ...baseMeta,
      verdict: mismatchCode,
      verdictNumber: 3,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[3],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.suspicious_discrepancy.displayLabel
        : V4_VERDICT_DEFINITIONS.registration_discrepancy.displayLabel,
      reasonCode: REASON_CODES.DISCREPANCY_OFFICIAL_USER_REPORTED_NOT_FOUND,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: 'Do not use this pack until you re-check the printed number carefully or ask NAFDAC directly.',
    };
  }

  // Outcome === 'found'
  if (input.category === 'household') {
    flags.push('HOUSEHOLD_CATEGORY_LIMITED');
    const summary = 'Household chemical and cleaning products cannot receive a registration match in TrueLabel v1.';
    return {
      ...baseMeta,
      verdict: unconfirmedCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_CATEGORY_UNSUPPORTED_FOR_POSITIVE,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: 'Read all safety warnings printed on the container carefully.',
    };
  }

  // Check status or expiry date entered from NAFDAC (Ongoing Renewal is NOT expired and NOT fully active)
  const isOngoingRenewal = oc.status === 'ongoing_renewal';
  const parsedOfficialExpiry =
    oc.expiresOn && !isOngoingRenewal
      ? evaluateDateStatus(oc.expiresOn, undefined, now)
      : undefined;
  const isOfficialRecordExpired =
    oc.status === 'expired' ||
    oc.status === 'inactive' ||
    Boolean(parsedOfficialExpiry && !parsedOfficialExpiry.isAmbiguous && parsedOfficialExpiry.isExpired);

  if (isOfficialRecordExpired) {
    const datePart =
      parsedOfficialExpiry && parsedOfficialExpiry.humanReadableExpiry !== 'Not specified'
        ? parsedOfficialExpiry.humanReadableExpiry
        : oc.expiresOn?.trim();
    const statusWord = oc.status === 'inactive' ? 'inactive' : 'expired';
    const summary = datePart
      ? `NAFDAC's record for ${input.registrationNumber} is marked ${statusWord} (expiry or status date: ${datePart}).`
      : `NAFDAC's record for ${input.registrationNumber} is marked ${statusWord}.`;
    discrepancies.push(summary);

    return {
      ...baseMeta,
      verdict: mismatchCode,
      verdictNumber: 3,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[3],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.suspicious_discrepancy.displayLabel
        : V4_VERDICT_DEFINITIONS.registration_discrepancy.displayLabel,
      reasonCode: REASON_CODES.DISCREPANCY_OFFICIAL_USER_FOUND_EXPIRED,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: 'Check with the seller, manufacturer, or NAFDAC whether this registration has been renewed.',
    };
  }

  // Compare product name, physical manufacturer (NAPAMS), and applicant (Greenbook) separately
  const normPackProd = normalizeText(input.productName);
  const normOcProd = normalizeText(oc.productName);

  const idCheck = matchIdentity(
    input.brand,
    input.productName,
    input.manufacturer,
    undefined,
    oc.productName,
    officialManufacturer,
    {
      packApplicant: input.applicant,
      recordApplicant: officialApplicant,
    }
  );

  // Unit-aware structured medicine strength comparison when Greenbook strength & pack strength are both provided
  const strengthCheck = compareMedicineStrengths(input.medicineStrength, oc.strength);

  // Priority 2: Explicit material mismatch on product name, brand, manufacturer, applicant, or medicine strength
  if (idCheck.isMaterialMismatch || strengthCheck.outcome === 'mismatched') {
    if (idCheck.isLookalikeName && !flags.includes('LOOKALIKE_NAME')) {
      flags.push('LOOKALIKE_NAME');
    }
    const summary =
      strengthCheck.outcome === 'mismatched'
        ? `NAFDAC's record for this number lists strength "${oc.strength}", which differs from "${input.medicineStrength}" on this pack.`
        : "NAFDAC's record for this number describes a different product or maker.";
    discrepancies.push(
      `NAFDAC record shows "${oc.productName || 'Unknown'}" (${officialEntitySummary}) instead of pack details.`
    );
    return {
      ...baseMeta,
      verdict: mismatchCode,
      verdictNumber: 3,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[3],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.suspicious_discrepancy.displayLabel
        : V4_VERDICT_DEFINITIONS.registration_discrepancy.displayLabel,
      reasonCode: REASON_CODES.DISCREPANCY_OFFICIAL_USER_FOUND_MISMATCH,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: 'Compare the product name and registration details on the pack against what NAFDAC showed before using this item.',
    };
  }

  // Priority 3A: Usable pack product name AND valid product-name match are strictly required.
  // A brand match alone without a matching pack product name must NEVER produce registration_verified.
  if (
    !normPackProd ||
    !normOcProd ||
    idCheck.productNameOutcome !== 'matched' ||
    !idCheck.overallIdentityMatch
  ) {
    const summary = `You found ${oc.productName || 'a record'} (${officialEntitySummary}) on ${registerTitle}, but no usable pack product name was entered to confirm that this pack matches the record.`;
    return {
      ...baseMeta,
      verdict: unconfirmedCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_CRITICAL_FIELD_MISSING,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: 'Enter the full product name printed on the pack to finish the comparison.',
    };
  }

  // Priority 3B: Unparseable strength fails closed to inconclusive rather than a positive match
  if (strengthCheck.outcome === 'inconclusive') {
    const summary = `The medicine strength entered ("${input.medicineStrength}" vs "${oc.strength}") could not be reliably parsed by numeric value and unit to confirm an exact match.`;
    return {
      ...baseMeta,
      verdict: unconfirmedCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_IDENTITY_AMBIGUOUS,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: 'Re-enter the strength with clear numeric values and units (for example, 500mg or 20mg/120mg), or ask a pharmacist.',
    };
  }

  // Priority 3C: Explicit status / active-record gate under source-specific rules.
  // An unknown status (or missing Greenbook status, or unparseable/ambiguous official expiry)
  // must NEVER become an active record or positive verification outcome.
  const hasInvalidOfficialExpiry = Boolean(
    oc.expiresOn?.trim() &&
      !isOngoingRenewal &&
      (!parsedOfficialExpiry?.expiryDateParsed || parsedOfficialExpiry.isAmbiguous)
  );
  const isStatusUnknownOrMissing =
    oc.status === 'unknown' ||
    (oc.registerSearched === 'greenbook' && !oc.status) ||
    hasInvalidOfficialExpiry;

  if (isStatusUnknownOrMissing) {
    gateChecks.activeRecordFound = false;
    const summary = hasInvalidOfficialExpiry
      ? `You entered details from ${registerTitle}, but the registration expiry date ("${oc.expiresOn}") could not be verified unambiguously.`
      : `You entered details from ${registerTitle}, but the registration status was unknown or not shown, so active registration cannot be confirmed.`;
    return {
      ...baseMeta,
      verdict: unconfirmedCode,
      verdictNumber: 4,
      verdictDefinition: LEGACY_VERDICT_DEFINITIONS[4],
      displayLabel: preferConsumer
        ? V4_VERDICT_DEFINITIONS.could_not_verify.displayLabel
        : V4_VERDICT_DEFINITIONS.could_not_confirm.displayLabel,
      reasonCode: REASON_CODES.UNCONFIRMED_RECORD_INCOMPLETE,
      explanation: summary,
      summary,
      mandatoryCaveat: false,
      nextRecommendedAction: 'Check the status or expiry date shown on NAFDAC before relying on this registration check.',
    };
  }

  // Matched & active (or Ongoing Renewal — explicitly distinguished from active)
  const hasExplicitActiveEvidence =
    oc.status === 'active' ||
    (oc.registerSearched === 'napams' &&
      oc.status === undefined &&
      (!oc.expiresOn?.trim() ||
        Boolean(
          parsedOfficialExpiry &&
            !parsedOfficialExpiry.isAmbiguous &&
            parsedOfficialExpiry.expiryDateParsed &&
            !parsedOfficialExpiry.isExpired
        )));

  gateChecks.activeRecordFound = !isOngoingRenewal && hasExplicitActiveEvidence;
  gateChecks.brandMatches = idCheck.brandMatches;
  gateChecks.registrationNumberMatches = true;
  gateChecks.recordComplete = true;

  const summary = isOngoingRenewal
    ? `The details you entered from ${registerTitle} match this pack, with registration status listed as Ongoing Renewal (renewal in progress — not expired, and not currently marked active).`
    : `The details you entered from ${registerTitle} match the product name and registration details printed on this pack.`;
  return {
    ...baseMeta,
    verdict: matchedCode,
    verdictNumber: 1,
    verdictDefinition: LEGACY_VERDICT_DEFINITIONS[1],
    displayLabel: preferConsumer
      ? V4_VERDICT_DEFINITIONS.registration_verified.displayLabel
      : V4_VERDICT_DEFINITIONS.registry_match.displayLabel,
    reasonCode: REASON_CODES.REGISTRY_MATCH_ALL_CONDITIONS_PASSED,
    explanation: summary,
    summary,
    mandatoryCaveat: true,
    mandatoryCaveatText: MANDATORY_COPIED_NUMBER_CAVEAT,
    discrepancies: [],
    nextRecommendedAction:
      'Always inspect physical seals, tamper bands, and packaging quality. A registered number can appear on a copied pack.',
  };
}
