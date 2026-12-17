/**
 * ============================================================================
 * TRUELABEL DOMAIN: VERIFICATION ORCHESTRATOR
 * Coordinates independent verification providers in parallel:
 * - Product Registration (Statutory Neon DB / NAFDAC Green Book / NAFDAC iRIMS)
 * - Public Safety Alerts & Recalls (Local Curated + Live NAFDAC Official Feed)
 * - Serialized Pack Authentication (NAFDAC MAS / Participating Manufacturer Gateway)
 * - GS1 Traceability / DataMatrix
 * ============================================================================
 */

import {
  AggregatedVerificationEvidence,
  IProductRegistrationProvider,
  ISafetyAlertProvider,
  IPackAuthenticationProvider,
  ITraceabilityProvider,
  RegistrationProviderResult,
  PackAuthenticationResult,
  TraceabilityProviderResult,
} from './types';
import { ProductCategory, RegistryRecordEvidence, MatchedAlertEvidence } from '../types';
import { evaluateVerdict, CombinedVerdictResult, VerdictEvaluationOptions } from '../verdict-engine';
import { StatutoryRegistryProvider } from './statutory-registry-provider';
import { NafdacGreenbookProvider } from './nafdac-greenbook-provider';
import { NafdacIRIMSAdapter } from './nafdac-irims-provider';
import { NafdacSafetyAlertProvider } from './safety-alert-provider';
import { NafdacMasAuthenticationProvider } from './mas-authentication-provider';
import { ManufacturerVerificationAdapter } from './manufacturer-verification-provider';
import { Gs1TraceabilityProvider } from './gs1-traceability-provider';
import {
  buildStructuredVerificationSummary,
  StructuredVerificationSummary,
} from '../verification/result-mapper';
import { ExtractedVerificationAttributes } from '../verification/types';
import { recordVerificationAudit } from '@/lib/db/audit-repository';

export interface VerificationRequest {
  scanId?: string;
  registrationNumber?: string;
  isNumberConfirmedByUser?: boolean;
  brand?: string;
  productName?: string;
  manufacturer?: string;
  applicant?: string;
  activeIngredients?: string;
  dosageForm?: string;
  countryOfManufacture?: string;
  isIdentityConfirmedByUser?: boolean;
  category?: ProductCategory;
  medicineStrength?: string;
  isStrengthConfirmedByUser?: boolean;
  batchNumber?: string;
  expiryDate?: string;
  expiryFormatPreference?: import('../date-validation').DateFormatPreference;
  manufactureDate?: string;
  serialNumber?: string;
  barcodeData?: string;
  authenticationCode?: string;
  masProvider?: import('./types').MasProviderId | 'unknown';
  packText?: string;
  isManuallyEntered?: boolean;
  isNameSearch?: boolean;
  persistAudit?: boolean;
  officialCheck?: import('../official-check').OfficialCheckInput;
}

export class VerificationOrchestrator {
  private registrationProviders: IProductRegistrationProvider[];
  private alertProvider: ISafetyAlertProvider;
  private authProvider: IPackAuthenticationProvider;
  private manufacturerProvider: ManufacturerVerificationAdapter;
  private traceabilityProvider: ITraceabilityProvider;

  constructor(options?: {
    registrationProviders?: IProductRegistrationProvider[];
    alertProvider?: ISafetyAlertProvider;
    authProvider?: IPackAuthenticationProvider;
    manufacturerProvider?: ManufacturerVerificationAdapter;
    traceabilityProvider?: ITraceabilityProvider;
  }) {
    this.registrationProviders = options?.registrationProviders || [
      new StatutoryRegistryProvider(),
      new NafdacGreenbookProvider(),
      new NafdacIRIMSAdapter(),
    ];
    this.alertProvider = options?.alertProvider || new NafdacSafetyAlertProvider();
    this.authProvider = options?.authProvider || new NafdacMasAuthenticationProvider();
    this.manufacturerProvider = options?.manufacturerProvider || new ManufacturerVerificationAdapter();
    this.traceabilityProvider = options?.traceabilityProvider || new Gs1TraceabilityProvider();
  }

  /**
   * Queries all relevant providers in parallel with timeout safeguards.
   */
  async gatherEvidence(request: VerificationRequest): Promise<AggregatedVerificationEvidence> {
    const checkedAt = new Date().toISOString();

    // 1. Prepare parallel queries
    const alertPromise = this.alertProvider.findAlerts({
      batchNumber: request.batchNumber,
      productName: request.productName,
      brand: request.brand,
      registrationNumber: request.registrationNumber,
      category: request.category,
    });

    const regPromise = this.queryAllRegistrationSources(request);

    const authPromise: Promise<PackAuthenticationResult | undefined> = request.authenticationCode
      ? (async () => {
          const masRes = await this.authProvider.authenticate({
            authenticationCode: request.authenticationCode!,
            brand: request.brand,
            productName: request.productName,
            manufacturer: request.manufacturer,
            category: request.category,
            providerHint: request.masProvider,
            packText: request.packText,
          });
          if (
            (masRes.status === 'unsupported_provider' ||
              masRes.status === 'provider_unknown' ||
              masRes.status === 'unavailable') &&
            this.manufacturerProvider.isConfigured()
          ) {
            const partnerRes = await this.manufacturerProvider.authenticate({
              authenticationCode: request.authenticationCode!,
              brand: request.brand,
              productName: request.productName,
              manufacturer: request.manufacturer,
              category: request.category,
              packText: request.packText,
            });
            if (
              partnerRes.status === 'authenticated' ||
              partnerRes.status === 'already_verified' ||
              partnerRes.status === 'invalid_code'
            ) {
              return partnerRes;
            }
          }
          return masRes;
        })()
      : Promise.resolve(undefined);

    const tracePromise: Promise<TraceabilityProviderResult | undefined> =
      request.barcodeData || request.batchNumber
        ? this.traceabilityProvider.resolveTraceability({
            rawBarcode: request.barcodeData,
            batchNumber: request.batchNumber,
            expiryDate: request.expiryDate,
          })
        : Promise.resolve(undefined);

    const [alertResult, regAgg, authenticationResult, traceabilityResult] =
      await Promise.all([alertPromise, regPromise, authPromise, tracePromise]);

    return {
      registrationResult: regAgg.primary,
      additionalRegistrationResults: regAgg.allResults,
      alertResult,
      authenticationResult,
      traceabilityResult,
      checkedAt,
    };
  }

  /**
   * Queries all configured registration providers in parallel so secondary official sources
   * (Green Book, iRIMS) are consulted alongside curated statutory records.
   * Ensures:
   * 1. Independently verified official records take precedence over unverified DB entries.
   * 2. Multiple matched records are preserved in `allResults` for cross-source conflict detection.
   * 3. An outage on an optional secondary source never invalidates a valid match or clean not_found.
   */
  private async queryAllRegistrationSources(
    request: VerificationRequest
  ): Promise<{
    primary: RegistrationProviderResult;
    allResults: RegistrationProviderResult[];
  }> {
    const regNo = request.registrationNumber?.trim();
    const settled = await Promise.all(
      this.registrationProviders.map(async (provider, idx): Promise<RegistrationProviderResult> => {
        try {
          let result: RegistrationProviderResult;
          if (regNo) {
            result = await provider.lookupByNumber(regNo, request.category);
            if (
              result.status === 'not_found' &&
              request.isNameSearch &&
              (request.productName || request.brand)
            ) {
              const nameResult = await provider.searchByName({
                productName: request.productName,
                brand: request.brand,
                manufacturer: request.manufacturer,
                category: request.category,
              });
              if (nameResult.status === 'matched') {
                result = nameResult;
              }
            }
          } else {
            result = await provider.searchByName({
              productName: request.productName,
              brand: request.brand,
              manufacturer: request.manufacturer,
              category: request.category,
            });
          }
          return result;
        } catch (err: unknown) {
          return {
            providerId: provider.id || `provider-reg-${idx}`,
            providerName: provider.name || 'Registration Provider',
            status: 'unavailable',
            checkedAt: new Date().toISOString(),
            latencyMs: 0,
            sourceCoverage: provider.coverage || 'partial',
            errorMessage: (err as Error)?.message || 'Registration provider query failed',
          };
        }
      })
    );

    const matchedResults = settled.filter((r) => r.status === 'matched');
    if (matchedResults.length > 0) {
      // Prefer an independently verified official record over unverified/historical/synthetic records
      const verifiedOfficial = matchedResults.find(
        (r) => r.record?.evidenceClassification === 'independently_verified_official'
      );
      return {
        primary: verifiedOfficial || matchedResults[0]!,
        allResults: settled,
      };
    }

    const primaryRes = settled[0];
    if (primaryRes && primaryRes.status === 'unavailable') {
      return {
        primary: {
          providerId: primaryRes.providerId || 'provider-registry-statutory',
          providerName: primaryRes.providerName || 'NAFDAC Statutory Registry Records',
          status: 'unavailable',
          checkedAt: primaryRes.checkedAt || new Date().toISOString(),
          latencyMs: primaryRes.latencyMs || 0,
          sourceCoverage: 'partial',
          errorMessage:
            primaryRes.errorMessage || 'Statutory registry service unavailable or timed out.',
        },
        allResults: settled,
      };
    }

    const hasAnyNotFound = settled.some((r) => r.status === 'not_found');
    if (!hasAnyNotFound && settled.length > 0 && settled.every((r) => r.status === 'unavailable' || r.status === 'error')) {
      return {
        primary: settled[0]!,
        allResults: settled,
      };
    }

    return {
      primary: {
        providerId: 'provider-registry-none',
        providerName: 'NAFDAC Official Registries',
        status: 'not_found',
        checkedAt: new Date().toISOString(),
        latencyMs: 0,
        sourceCoverage: 'partial',
      },
      allResults: settled,
    };
  }

  /**
   * End-to-end Verification: Gathers evidence from all providers and executes
   * deterministic verdict engine + packaging consistency + audit persistence.
   */
  async verify(
    request: VerificationRequest,
    evalOptions?: VerdictEvaluationOptions
  ): Promise<
    CombinedVerdictResult & {
      evidence: AggregatedVerificationEvidence;
      structured: StructuredVerificationSummary;
      auditId: string | null;
    }
  > {
    const evidence = await this.gatherEvidence(request);

    // Map matched alert
    let matchedAlertEvidence: MatchedAlertEvidence | null = null;
    if (evidence.alertResult?.matchedAlert) {
      const ma = evidence.alertResult.matchedAlert;
      matchedAlertEvidence = {
        alertId: ma.alertId,
        alertNumber: ma.alertNumber,
        title: ma.title,
        issuedOn: ma.issuedOn,
        matchedField: ma.matchedField,
        matchedValue: ma.matchedValue,
        ruleUsed: ma.ruleUsed,
        sourceUrl: ma.sourceUrl,
        officialSourceUrl: ma.officialSourceUrl,
        retrievedAt: ma.retrievedAt,
        lastReviewDate: ma.verifiedAt,
        evidenceClassification: ma.evidenceClassification,
        isSyntheticFixture: ma.isSyntheticFixture,
        isProductionEligible: ma.isProductionEligible,
      };
    }

    // Map matched record
    let registryRecordEvidence: RegistryRecordEvidence | null = null;
    if (evidence.registrationResult?.record) {
      const rec = evidence.registrationResult.record;
      registryRecordEvidence = {
        registrationNumber: rec.registrationNumber,
        productName: rec.productName,
        brand: rec.brand,
        manufacturer: rec.manufacturer || undefined,
        applicant: rec.applicant || undefined,
        category: rec.category,
        status: rec.status,
        sourceCoverage: evidence.registrationResult.sourceCoverage,
        recordCompleteness: 'complete',
        sourceId: rec.sourceId,
        sourceName: rec.sourceName,
        sourceUrl: rec.sourceUrl,
        retrievedAt: rec.retrievedAt,
        lastVerifiedAt: rec.retrievedAt,
        verifiedAt: rec.verifiedAt,
        verifiedBy: rec.verifiedBy,
        registeredUntil: rec.registeredUntil,
        isExpired: rec.isExpired,
        fieldProvenance: rec.fieldProvenance,
        evidenceClassification: rec.evidenceClassification,
        isProductionEligible: rec.evidenceClassification === 'independently_verified_official',
      };
    }

    const regNo = request.registrationNumber?.trim() || '';
    const isNumberConfirmed = Boolean(regNo && request.isNumberConfirmedByUser);

    let verdictResult = evaluateVerdict(
      {
        registrationNumber: regNo,
        isNumberConfirmedByUser: isNumberConfirmed,
        brand: request.brand || '',
        productName: request.productName || '',
        manufacturer: request.manufacturer,
        applicant: request.applicant,
        isIdentityConfirmedByUser: Boolean(request.isIdentityConfirmedByUser),
        category: request.category || 'other',
        medicineStrength: request.medicineStrength,
        isStrengthConfirmedByUser: request.isStrengthConfirmedByUser,
        batchNumber: request.batchNumber,
        expiryDate: request.expiryDate,
        expiryFormatPreference: request.expiryFormatPreference,
        manufactureDate: request.manufactureDate,
        isManuallyEntered: request.isManuallyEntered,
        barcodeData: request.barcodeData,
        authenticationCode: request.authenticationCode,
        officialCheck: request.officialCheck,
      },
      matchedAlertEvidence,
      registryRecordEvidence,
      {
        ...evalOptions,
        lookupFailedOrTimedOut: evidence.registrationResult?.status === 'unavailable',
        authenticationResult: evidence.authenticationResult,
        traceabilityResult: evidence.traceabilityResult,
        isBrandOnlyAlert: evidence.alertResult?.status === 'brand_advisory_only',
        officialCheck: request.officialCheck ?? evalOptions?.officialCheck,
      }
    );

    const extractedAttrs: ExtractedVerificationAttributes = {
      registrationNumber: regNo || undefined,
      productName: request.productName?.trim() || undefined,
      brand: request.brand?.trim() || undefined,
      manufacturer: request.manufacturer?.trim() || undefined,
      applicant: request.applicant?.trim() || undefined,
      activeIngredients: request.activeIngredients?.trim() || undefined,
      dosageForm: request.dosageForm?.trim() || undefined,
      strength: request.medicineStrength?.trim() || undefined,
      category: request.category || 'other',
      countryOfManufacture: request.countryOfManufacture?.trim() || undefined,
      batchNumber: request.batchNumber?.trim() || undefined,
      expiryDate: request.expiryDate?.trim() || undefined,
      manufactureDate: request.manufactureDate?.trim() || undefined,
      serialNumber:
        request.serialNumber?.trim() ||
        evidence.traceabilityResult?.parsedData?.serialNumber ||
        undefined,
      barcodeData: request.barcodeData?.trim() || undefined,
    };

    const structured = buildStructuredVerificationSummary(
      extractedAttrs,
      evidence,
      verdictResult,
      evidence.additionalRegistrationResults
    );

    // If independent official sources disagree materially on the same registration number,
    // elevate positive verdict to suspicious_discrepancy so conflicting evidence is never presented as clean.
    const crossConflicts = structured.consistencyChecks.filter(
      (c) => c.field === 'cross_source_conflict'
    );
    if (
      crossConflicts.length > 0 &&
      (verdictResult.verdict === 'registration_verified' || verdictResult.verdict === 'registry_match')
    ) {
      const conflictMessages = crossConflicts.map((c) => c.detail);
      verdictResult = {
        ...verdictResult,
        verdict: evalOptions?.preferConsumerVerdicts === false ? 'registration_discrepancy' : 'suspicious_discrepancy',
        displayLabel: 'Suspicious discrepancy',
        reasonCode: 'CROSS_SOURCE_REGISTRY_CONFLICT',
        summary: 'Conflicting records were returned across official verification sources.',
        explanation: `${conflictMessages.join(' ')} Do not rely on packaging details until you verify directly with NAFDAC or consult a licensed pharmacist.`,
        mandatoryCaveat: false,
        discrepancies: [...(verdictResult.discrepancies || []), ...conflictMessages],
      };
    }

    let auditId: string | null = null;
    if (request.persistAudit !== false) {
      auditId = await recordVerificationAudit({
        scanId: request.scanId,
        extracted: extractedAttrs,
        sourcesConsulted: structured.sourcesConsulted,
        sourceResponseStatus: evidence.registrationResult?.status || 'unknown',
        matchingEvidence: evidence.registrationResult?.record
          ? {
              sourceId: evidence.registrationResult.record.sourceId,
              sourceName: evidence.registrationResult.record.sourceName,
              registrationNumber: evidence.registrationResult.record.registrationNumber,
              productName: evidence.registrationResult.record.productName,
              evidenceClassification: evidence.registrationResult.record.evidenceClassification,
            }
          : undefined,
        mismatchDetails: structured.consistencyChecks.filter((c) => c.status === 'mismatch'),
        registrationStatus: structured.registrationStatus,
        authenticityStatus: structured.authenticityStatus,
        overallState: structured.overallState,
        cacheStatus: structured.cacheStatus,
      });
    }

    return {
      ...verdictResult,
      evidence,
      structured,
      auditId,
    };
  }
}
