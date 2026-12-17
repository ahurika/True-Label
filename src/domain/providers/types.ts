/**
 * ============================================================================
 * TRUELABEL DOMAIN: VERIFICATION PROVIDER INTERFACES & EVIDENCE TYPES
 * Provider-based verification architecture (PRD §5 & Architecture Overhaul).
 * ============================================================================
 */

import { ProductCategory, EvidenceClassification, RegistryStatus } from '../types';

/**
 * Hard compile-time kill-switch for outbound NAFDAC network calls.
 * Must NEVER read from process.env so no deployment environment can toggle it on.
 * Consumers perform NAFDAC lookups in their own browser via verified official links.
 */
export const NAFDAC_LIVE_LOOKUP = false as const;

/**
 * Standardized status of external provider integrations.
 */
export type ProviderIntegrationStatus =
  | 'available_and_authorized'
  | 'available_credentials_required'
  | 'requires_commercial_partnership'
  | 'no_public_api_found'
  | 'not_currently_accessible'
  | 'not_applicable';

/**
 * Verified product registration record returned by a registration provider.
 */
export interface VerifiedProductRecord {
  registrationNumber: string;
  productName: string;
  brand?: string;
  manufacturer?: string;
  applicant?: string;
  category: ProductCategory;
  status: RegistryStatus;
  registeredUntil?: string;
  isExpired?: boolean;
  dosageForm?: string;
  activeIngredients?: string;
  strength?: string;
  countryOfManufacture?: string;
  sourceId: string;
  sourceName: string;
  sourceUrl?: string;
  retrievedAt: string;
  verifiedAt?: string;
  verifiedBy?: string;
  evidenceClassification: EvidenceClassification;
  isOfficialSource: boolean;
  fieldProvenance: Record<string, string>;
}

/**
 * Query parameters for looking up registration records.
 */
export interface RegistrationLookupQuery {
  registrationNumber?: string;
  productName?: string;
  brand?: string;
  manufacturer?: string;
  category?: ProductCategory;
}

/**
 * Result returned by a ProductRegistrationProvider.
 */
export interface RegistrationProviderResult {
  providerId: string;
  providerName: string;
  status: 'matched' | 'not_found' | 'error' | 'unavailable';
  record?: VerifiedProductRecord;
  similarRecords?: VerifiedProductRecord[];
  checkedAt: string;
  latencyMs: number;
  sourceCoverage: 'complete' | 'partial' | 'none';
  cached?: boolean;
  cacheExpiresAt?: string;
  errorMessage?: string;
}

/**
 * Batch verification query.
 */
export interface BatchVerificationQuery {
  batchNumber: string;
  registrationNumber?: string;
  productName?: string;
  gtin?: string;
}

/**
 * Result returned by a BatchVerificationProvider.
 */
export interface BatchVerificationResult {
  providerId: string;
  providerName: string;
  status: 'valid_batch' | 'expired_batch' | 'recalled_batch' | 'unregistered_batch' | 'unverified' | 'unavailable';
  batchNumber: string;
  manufactureDate?: string;
  expiryDate?: string;
  recallNotice?: string;
  checkedAt: string;
  latencyMs: number;
  cached?: boolean;
  cacheExpiresAt?: string;
  errorMessage?: string;
}

export type MasProviderId = 'sproxil' | 'mpedigree' | 'pharmasecure' | 'savante' | 'kezzler';

export interface AuthenticationNotice {
  providerId?: MasProviderId | 'unknown';
  providerName: string;
  shortcode?: string;
  instructions: string;
  isAutomatedAuth: boolean;
  disclaimer: string;
  selectionSource?: 'packaging_evidence' | 'consumer_selected' | 'unresolved';
}

/**
 * Pack authentication query (e.g. MAS scratch-off code, serialized pack PIN).
 */
export interface PackAuthenticationQuery {
  authenticationCode: string; // One-time scratch code or token
  productName?: string;
  brand?: string;
  manufacturer?: string;
  category?: ProductCategory;
  providerHint?: MasProviderId | 'unknown';
  packText?: string;
}

/**
 * Result returned by a PackAuthenticationProvider.
 */
export interface PackAuthenticationResult {
  providerId: string;
  providerName: string;
  status:
  | 'authenticated'
  | 'already_verified'
  | 'invalid_code'
  | 'unsupported_provider'
  | 'provider_unknown'
  | 'unavailable';
  codeSubmitted: string;
  message: string;
  authenticatingEntity?: string;
  shortcode?: string;
  firstVerifiedAt?: string;
  checkedAt: string;
  latencyMs: number;
  errorMessage?: string;
  notice?: AuthenticationNotice;
}

/**
 * Safety alert query criteria.
 */
export interface SafetyAlertQuery {
  batchNumber?: string;
  productName?: string;
  brand?: string;
  registrationNumber?: string;
  category?: ProductCategory;
}

export interface VerifiedAlertNotice {
  alertId: string;
  alertNumber: string;
  title: string;
  issuedOn?: string;
  category?: ProductCategory;
  matchedField: 'batch_number' | 'affected_pack_name' | 'brand_only';
  matchedValue: string;
  ruleUsed: string;
  sourceUrl: string;
  officialSourceUrl: string;
  retrievedAt: string;
  verifiedAt?: string;
  evidenceClassification: EvidenceClassification;
  isSyntheticFixture: boolean;
  isProductionEligible: boolean;
}

/**
 * Result returned by a SafetyAlertProvider.
 */
export interface SafetyAlertProviderResult {
  providerId: string;
  providerName: string;
  status: 'alert_found' | 'no_alert' | 'brand_advisory_only' | 'error' | 'unavailable';
  matchedAlert?: VerifiedAlertNotice;
  brandAdvisoryAlerts?: VerifiedAlertNotice[];
  totalAlertsIndexed: number;
  indexFreshnessDate: string;
  checkedAt: string;
  latencyMs: number;
  cached?: boolean;
  cacheExpiresAt?: string;
  errorMessage?: string;
}

/**
 * GS1 / DataMatrix parsed identifier and query.
 */
export interface TraceabilityQuery {
  rawBarcode?: string;
  gtin?: string;
  serialNumber?: string;
  batchNumber?: string;
  expiryDate?: string;
}

/**
 * Result returned by a TraceabilityProvider (e.g. GS1 Nigeria / NAFDAC TIS).
 */
export interface TraceabilityProviderResult {
  providerId: string;
  providerName: string;
  status:
  | 'verified_traceable'
  | 'gtin_registered'
  | 'structure_valid'
  | 'parsed_only'
  | 'unregistered_gtin'
  | 'not_traceable'
  | 'unavailable';
  parsedData?: {
    gtin?: string;
    serialNumber?: string;
    batchNumber?: string;
    expiryDate?: string;
  };
  productName?: string;
  brandOwner?: string;
  countryOfOrigin?: string;
  message?: string;
  checkedAt: string;
  latencyMs: number;
  cached?: boolean;
  cacheExpiresAt?: string;
  errorMessage?: string;
}

/**
 * Product Registration Provider Interface.
 */
export interface IProductRegistrationProvider {
  readonly id: string;
  readonly name: string;
  readonly coverage: 'complete' | 'partial' | 'none';
  readonly isLiveOfficialApi: boolean;
  readonly usesCuratedOfficialSources: boolean;
  lookupByNumber(regNo: string, category?: ProductCategory): Promise<RegistrationProviderResult>;
  searchByName(query: RegistrationLookupQuery): Promise<RegistrationProviderResult>;
}

/**
 * Batch Verification Provider Interface.
 */
export interface IBatchVerificationProvider {
  readonly id: string;
  readonly name: string;
  verifyBatch(query: BatchVerificationQuery): Promise<BatchVerificationResult>;
}

/**
 * Pack Authentication Provider Interface (MAS / Serialized Pack).
 */
export interface IPackAuthenticationProvider {
  readonly id: string;
  readonly name: string;
  authenticate(query: PackAuthenticationQuery): Promise<PackAuthenticationResult>;
}

/**
 * Public Safety Alert Provider Interface.
 */
export interface ISafetyAlertProvider {
  readonly id: string;
  readonly name: string;
  findAlerts(query: SafetyAlertQuery): Promise<SafetyAlertProviderResult>;
}

/**
 * Traceability Provider Interface (GS1 / NAFDAC TIS).
 */
export interface ITraceabilityProvider {
  readonly id: string;
  readonly name: string;
  resolveTraceability(query: TraceabilityQuery): Promise<TraceabilityProviderResult>;
}

/**
 * Aggregated evidence collected across all active providers for a verification evaluation.
 */
export interface AggregatedVerificationEvidence {
  registrationResult?: RegistrationProviderResult;
  alertResult?: SafetyAlertProviderResult;
  additionalRegistrationResults?: RegistrationProviderResult[];
  batchResult?: BatchVerificationResult;
  authenticationResult?: PackAuthenticationResult;
  traceabilityResult?: TraceabilityProviderResult;
  checkedAt: string;
}
