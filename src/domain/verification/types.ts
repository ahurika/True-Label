import { ProductCategory } from '../types';

/**
 * Strongly typed backend verification states (Website-Based Verification Spec §6).
 */
export type RegistryVerificationState =
  | 'REGISTERED'
  | 'REGISTRATION_MISMATCH'
  | 'NOT_FOUND'
  | 'EXPIRED_REGISTRATION'
  | 'SOURCE_UNAVAILABLE'
  | 'INSUFFICIENT_INFORMATION';

export type AuthenticityVerificationState =
  | 'AUTHENTICITY_CONFIRMED'
  | 'AUTHENTICITY_UNCONFIRMED'
  | 'SUSPICIOUS';

export type OverallVerificationState =
  | RegistryVerificationState
  | AuthenticityVerificationState;

export type SourceAvailabilityStatus =
  | 'available'
  | 'cached'
  | 'not_configured'
  | 'rate_limited'
  | 'timeout'
  | 'unavailable';

export interface SourceConsultedRecord {
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  availabilityStatus: SourceAvailabilityStatus;
  outcome: 'matched' | 'not_found' | 'expired' | 'mismatch' | 'unavailable' | 'advisory' | 'parsed_only';
  checkedAt: string;
  latencyMs: number;
  cached: boolean;
  cacheExpiresAt?: string;
  recordReference?: string;
  errorMessage?: string;
}

export interface PackagingConsistencyItem {
  field:
    | 'registration_number'
    | 'product_name'
    | 'brand'
    | 'manufacturer_or_applicant'
    | 'active_ingredients'
    | 'dosage_form'
    | 'strength'
    | 'cross_source_conflict';
  label: string;
  extractedValue?: string;
  officialValue?: string;
  status: 'match' | 'mismatch' | 'missing' | 'not_applicable';
  severity: 'critical' | 'warning' | 'info';
  detail: string;
}

export interface BatchAndExpiryObservation {
  batchNumber?: string;
  expiryDate?: string;
  manufactureDate?: string;
  isBatchVerifiedOfficially: boolean;
  isPackExpired: boolean;
  hasDateInconsistency: boolean;
  observations: string[];
}

export interface ExtractedVerificationAttributes {
  registrationNumber?: string;
  productName?: string;
  brand?: string;
  manufacturer?: string;
  applicant?: string;
  activeIngredients?: string;
  dosageForm?: string;
  strength?: string;
  category: ProductCategory;
  countryOfManufacture?: string;
  batchNumber?: string;
  expiryDate?: string;
  manufactureDate?: string;
  serialNumber?: string;
  barcodeData?: string;
}
