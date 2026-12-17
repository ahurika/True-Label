/**
 * ============================================================
 * TRUELABEL DOMAIN TYPES (PRD v4.0 & Consumer Overhaul)
 * Authoritative domain models and enums for deterministic verification.
 * ============================================================
 */

export type ProductCategory =
  | 'medicine'
  | 'food'
  | 'beverage'
  | 'water'
  | 'cosmetic'
  | 'toothpaste'
  | 'device'
  | 'herbal'
  | 'household'
  | 'other';

/**
 * 6 Evidence-based consumer verdicts (PRD v4.0 & Consumer Verification Overhaul)
 */
export type ConsumerVerdictCode =
  | 'authentication_confirmed'
  | 'registration_verified'
  | 'safety_alert'
  | 'suspicious_discrepancy'
  | 'could_not_verify'
  | 'service_unavailable';

/**
 * Legacy v4.0 verdict codes preserved for full backward compatibility
 */
export type LegacyVerdictCodeV4 =
  | 'alert_match'
  | 'registration_discrepancy'
  | 'could_not_confirm'
  | 'registry_match';

export type VerdictCode = ConsumerVerdictCode | LegacyVerdictCodeV4;

export type VerdictPriority = 1 | 2 | 3 | 4 | 5 | 6;

export type SourceCoverage = 'complete' | 'partial' | 'none';

export type RecordCompleteness = 'complete' | 'incomplete';

export type RegistryStatus = 'active' | 'ongoing_renewal' | 'inactive' | 'unknown';

export type FlagCode =
  | 'LOOKALIKE_NAME'
  | 'ALERT_ON_BRAND'
  | 'ALERT_ON_BRAND_ONLY'
  | 'ALERT_MATCHED'
  | 'MISSING_REGISTRATION_NUMBER'
  | 'DATE_ISSUE'
  | 'EXPIRED_PRODUCT'
  | 'SELLER_CONCERN'
  | 'INCOMPLETE_SOURCE'
  | 'MEDICINE_STRENGTH_UNCONFIRMED'
  | 'HOUSEHOLD_CATEGORY_LIMITED'
  | 'PARTIAL_SOURCE_NO_MATCH';

export interface VerdictDefinition {
  code: VerdictCode;
  priority: VerdictPriority;
  displayLabel: string;
  shortLabel: string;
  meaning: string;
  iconName: 'Bell' | 'Flag' | 'MagnifierQuestion' | 'Ledger';
  mandatoryCaveat: boolean;
  statusTokenIndex: 1 | 2 | 3 | 4;
}

export const V4_VERDICT_DEFINITIONS: Record<VerdictCode, VerdictDefinition> = {
  // Consumer Verdict 1: Serialized / Scratch Pack Authentication
  authentication_confirmed: {
    code: 'authentication_confirmed',
    priority: 1,
    displayLabel: 'Authentication confirmed',
    shortLabel: 'Authenticated',
    meaning: 'The unique packaging security code or serialized identifier was verified by the authorized authentication service.',
    iconName: 'Ledger',
    mandatoryCaveat: false,
    statusTokenIndex: 1,
  },

  // Consumer Verdict 2 / Legacy alert_match: Official Safety Alert or Recall
  safety_alert: {
    code: 'safety_alert',
    priority: 2,
    displayLabel: 'Matches a NAFDAC safety alert',
    shortLabel: 'Safety alert',
    meaning: 'An official warning or recall notice has been issued by NAFDAC for this product or batch.',
    iconName: 'Bell',
    mandatoryCaveat: false,
    statusTokenIndex: 4,
  },
  alert_match: {
    code: 'alert_match',
    priority: 2,
    displayLabel: 'Matches a NAFDAC alert',
    shortLabel: 'Alert match',
    meaning: 'A specific official alert matches the confirmed product evidence',
    iconName: 'Bell',
    mandatoryCaveat: false,
    statusTokenIndex: 4,
  },

  // Consumer Verdict 3 / Legacy registration_discrepancy: Discrepancy
  suspicious_discrepancy: {
    code: 'suspicious_discrepancy',
    priority: 3,
    displayLabel: 'Registration discrepancy detected',
    shortLabel: 'Discrepancy',
    meaning: 'Official records contradict details printed on this package.',
    iconName: 'Flag',
    mandatoryCaveat: false,
    statusTokenIndex: 3,
  },
  registration_discrepancy: {
    code: 'registration_discrepancy',
    priority: 3,
    displayLabel: "Registration details don't match",
    shortLabel: 'Discrepancy',
    meaning: 'Reliable evidence establishes a material registration-number or identity conflict',
    iconName: 'Flag',
    mandatoryCaveat: false,
    statusTokenIndex: 3,
  },

  // Consumer Verdict 4: Service Unavailable / Timeout
  service_unavailable: {
    code: 'service_unavailable',
    priority: 4,
    displayLabel: 'Verification service temporarily unavailable',
    shortLabel: 'Unavailable',
    meaning: 'Official verification servers could not be reached. This is a technical issue and does not indicate a product problem.',
    iconName: 'MagnifierQuestion',
    mandatoryCaveat: false,
    statusTokenIndex: 2,
  },

  // Consumer Verdict 5 / Legacy could_not_confirm: Could Not Verify
  could_not_verify: {
    code: 'could_not_verify',
    priority: 5,
    displayLabel: 'Could not verify from available records',
    shortLabel: 'Could not verify',
    meaning: 'No matching record was found in available official datasets. This does NOT mean the product is unregistered.',
    iconName: 'MagnifierQuestion',
    mandatoryCaveat: false,
    statusTokenIndex: 2,
  },
  could_not_confirm: {
    code: 'could_not_confirm',
    priority: 5,
    displayLabel: 'Could not confirm',
    shortLabel: 'Unconfirmed',
    meaning: 'Available evidence is insufficient to reach a reliable comparison',
    iconName: 'MagnifierQuestion',
    mandatoryCaveat: false,
    statusTokenIndex: 2,
  },

  // Consumer Verdict 6 / Legacy registry_match: Official Registration Verified
  registration_verified: {
    code: 'registration_verified',
    priority: 6,
    displayLabel: 'Official registration record matches',
    shortLabel: 'Registration matches',
    meaning: 'Printed registration details correspond to an active, verified official registration record.',
    iconName: 'Ledger',
    mandatoryCaveat: true,
    statusTokenIndex: 1,
  },
  registry_match: {
    code: 'registry_match',
    priority: 6,
    displayLabel: 'Registry details match',
    shortLabel: 'Registry match',
    meaning: 'Confirmed identity details correspond to a sufficiently complete, current and verified registry record',
    iconName: 'Ledger',
    mandatoryCaveat: true,
    statusTokenIndex: 1,
  },
};

export const VERDICT_DEFINITIONS_V4 = V4_VERDICT_DEFINITIONS;

export interface ConfirmedPackInput {
  registrationNumber: string;
  isNumberConfirmedByUser: boolean;
  brand: string;
  productName: string;
  manufacturer?: string;
  applicant?: string;
  isIdentityConfirmedByUser: boolean;
  category: ProductCategory;
  medicineStrength?: string;
  dosageForm?: string;
  activeIngredients?: string;
  printedDirections?: string;
  isStrengthConfirmedByUser?: boolean;
  batchNumber?: string;
  manufactureDate?: string;
  expiryDate?: string;
  netContent?: string;
  isManuallyEntered?: boolean;
  barcodeData?: string;
  authenticationCode?: string;
  expiryFormatPreference?: import('./date-validation').DateFormatPreference;
  officialCheck?: import('./official-check').OfficialCheckInput;
}

export type EvidenceTier = 'statutory_official' | 'user_entered_official';

export interface ExpiryEvaluationSummary {
  isExpired: boolean;
  isAmbiguous: boolean;
  parsedIso?: string;
  humanReadableExpiry?: string;
  chosenFormat?: import('./date-validation').DateFormatPreference;
  ambiguityQuestion?: string;
  recommendedFormat?: import('./date-validation').DateFormatPreference;
  recommendedLabel?: string;
  alternativeReadings?: {
    format: import('./date-validation').DateFormatPreference;
    label: string;
    iso: string;
    isExpired: boolean;
    isInLikelyWindow: boolean;
  }[];
  serverReferenceDateIso?: string;
}

export type EvidenceClassification =
  | 'independently_verified_official'
  | 'historical_official_record'
  | 'synthetic_test_fixture'
  | 'unverified_record';

export interface MatchedAlertEvidence {
  alertId: string;
  alertNumber: string;
  title: string;
  issuedOn?: string;
  matchedField: 'batch_number' | 'affected_pack_name' | 'brand_only';
  matchedValue: string;
  ruleUsed: string;
  sourceUrl?: string;
  officialSourceUrl?: string;
  retrievedAt?: string;
  lastReviewDate?: string;
  verifiedAt?: string;
  verifiedBy?: string;
  evidenceClassification?: EvidenceClassification;
  isSyntheticFixture?: boolean;
  isVerifiedOfficial?: boolean;
  isProductionEligible?: boolean;
}

export interface RegistryRecordEvidence {
  registrationNumber: string;
  productName: string;
  brand?: string;
  manufacturer?: string;
  applicant?: string;
  category: ProductCategory;
  status: RegistryStatus;
  sourceCoverage: SourceCoverage;
  recordCompleteness?: RecordCompleteness;
  sourceId: string;
  sourceName?: string;
  sourceUrl?: string;
  retrievedAt?: string;
  lastVerifiedAt?: string;
  verifiedAt?: string;
  verifiedBy?: string;
  registeredUntil?: string;
  isExpired?: boolean;
  fieldProvenance?: Record<string, string>;
  isSyntheticFixture?: boolean;
  isVerifiedOfficial?: boolean;
  evidenceClassification?: EvidenceClassification;
  isProductionEligible?: boolean;
}

export interface AuthenticationNotice {
  providerId?: 'sproxil' | 'mpedigree' | 'pharmasecure' | 'savante' | 'kezzler' | 'unknown';
  providerName: string;
  shortcode?: string;
  instructions: string;
  isAutomatedAuth: boolean;
  disclaimer: string;
  selectionSource?: 'packaging_evidence' | 'consumer_selected' | 'unresolved';
}

export interface EvidenceReference {
  type: 'alert' | 'registry' | 'provenance' | 'authentication' | 'traceability';
  sourceName: string;
  sourceUrl?: string;
  retrievedAt: string;
  lastVerifiedAt: string;
  checkedItem: string;
  finding: string;
}

export interface VerdictResult {
  verdict: VerdictCode;
  verdictDefinition: VerdictDefinition;
  displayLabel: string;
  reasonCode: string;
  explanation: string;
  mandatoryCaveat: boolean;
  mandatoryCaveatText?: string;
  evidenceReferences: EvidenceReference[];
  evidenceTier?: EvidenceTier;
  evidenceLabel?: string;
  enteredAt?: string;
  officialCheck?: import('./official-check').OfficialCheckInput;
  expiryEvaluation?: ExpiryEvaluationSummary;
  authenticationNotice?: AuthenticationNotice;
  matchedAlert?: MatchedAlertEvidence;
  registryRecord?: RegistryRecordEvidence;
  discrepancies: string[];
  flags: FlagCode[];
  sourceMetadata: {
    sourceName: string;
    sourceCoverage: SourceCoverage;
    recordCompleteness: RecordCompleteness;
    lastVerifiedAt: string;
    isStale: boolean;
  };
  matchingRuleVersion: string;
  decisionEngineVersion: string;
  nextRecommendedAction: string;
  gateChecks: {
    numberConfirmed: boolean;
    identityConfirmed: boolean;
    activeRecordFound: boolean;
    brandMatches: boolean;
    noAlertApplies: boolean;
    categoryApprovedForPositive: boolean;
    strengthConfirmedIfMedicine: boolean;
    recordComplete: boolean;
    sourceFresh: boolean;
    registrationNumberMatches?: boolean;
  };
}

export const MANDATORY_COPIED_NUMBER_CAVEAT =
  'A matching registration record does not prove that the physical contents of this pack are genuine or safe. A registered number can appear on a copied or counterfeit pack.';

export const MANDATORY_PHARMACIST_NOTICE =
  'For questions about using this medicine, speak with a pharmacist or qualified healthcare professional. TrueLabel does not prescribe or change medicine directions.';
