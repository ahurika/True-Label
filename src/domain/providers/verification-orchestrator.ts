/**
 * ============================================================================
 * TRUELABEL DOMAIN: VERIFICATION ORCHESTRATOR
 * Coordinates independent verification providers in parallel:
 * - Product Registration (Statutory Neon DB / Green Book)
 * - Public Safety Alerts & Recalls
 * - Serialized Pack Authentication (NAFDAC MAS)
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
import { NafdacSafetyAlertProvider } from './safety-alert-provider';
import { NafdacMasAuthenticationProvider } from './mas-authentication-provider';
import { Gs1TraceabilityProvider } from './gs1-traceability-provider';

export interface VerificationRequest {
  registrationNumber?: string;
  isNumberConfirmedByUser?: boolean;
  brand?: string;
  productName?: string;
  manufacturer?: string;
  isIdentityConfirmedByUser?: boolean;
  category?: ProductCategory;
  medicineStrength?: string;
  isStrengthConfirmedByUser?: boolean;
  batchNumber?: string;
  expiryDate?: string;
  manufactureDate?: string;
  barcodeData?: string;
  authenticationCode?: string;
  masProvider?: import('./types').MasProviderId | 'unknown';
  packText?: string;
  isManuallyEntered?: boolean;
  isNameSearch?: boolean;
}

export class VerificationOrchestrator {
  private registrationProviders: IProductRegistrationProvider[];
  private alertProvider: ISafetyAlertProvider;
  private authProvider: IPackAuthenticationProvider;
  private traceabilityProvider: ITraceabilityProvider;

  constructor(options?: {
    registrationProviders?: IProductRegistrationProvider[];
    alertProvider?: ISafetyAlertProvider;
    authProvider?: IPackAuthenticationProvider;
    traceabilityProvider?: ITraceabilityProvider;
  }) {
    this.registrationProviders = options?.registrationProviders || [
      new StatutoryRegistryProvider(),
      new NafdacGreenbookProvider(),
    ];
    this.alertProvider = options?.alertProvider || new NafdacSafetyAlertProvider();
    this.authProvider = options?.authProvider || new NafdacMasAuthenticationProvider();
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

    const regPromise = this.queryRegistration(request);

    const authPromise: Promise<PackAuthenticationResult | undefined> = request.authenticationCode
      ? this.authProvider.authenticate({
          authenticationCode: request.authenticationCode,
          brand: request.brand,
          productName: request.productName,
          category: request.category,
          providerHint: request.masProvider,
          packText: request.packText,
        })
      : Promise.resolve(undefined);

    const tracePromise: Promise<TraceabilityProviderResult | undefined> =
      request.barcodeData || request.batchNumber
        ? this.traceabilityProvider.resolveTraceability({
            rawBarcode: request.barcodeData,
            batchNumber: request.batchNumber,
            expiryDate: request.expiryDate,
          })
        : Promise.resolve(undefined);

    const [alertResult, registrationResult, authenticationResult, traceabilityResult] =
      await Promise.all([alertPromise, regPromise, authPromise, tracePromise]);

    return {
      registrationResult,
      alertResult,
      authenticationResult,
      traceabilityResult,
      checkedAt,
    };
  }

  /**
   * Queries registration providers in order of authority (Neon DB -> Green Book).
   * Ensures:
   * 1. A verified local statutory match is returned immediately and never invalidated by a secondary provider.
   * 2. An outage on the primary statutory DB is distinguished from a negative match ('not_found').
   * 3. An outage/unavailable status on an optional secondary provider (like Greenbook) does NOT override
   *    a valid 'not_found' result from the primary statutory database.
   */
  private async queryRegistration(
    request: VerificationRequest
  ): Promise<RegistrationProviderResult> {
    const regNo = request.registrationNumber?.trim();
    let primaryStatutoryFailed = false;
    let primaryStatutoryError: string | undefined;

    for (let i = 0; i < this.registrationProviders.length; i++) {
      const provider = this.registrationProviders[i];
      if (!provider) continue;

      try {
        let result: RegistrationProviderResult;
        if (regNo) {
          result = await provider.lookupByNumber(regNo, request.category);
          // If not found by number, but a product name or brand was provided in a name search,
          // check if the product exists in the registry under another registration number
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

        // If any provider matches, that is our authoritative record
        if (result.status === 'matched') {
          return result;
        }

        // Track if primary provider (index 0) failed or timed out
        if (i === 0 && result.status === 'unavailable') {
          primaryStatutoryFailed = true;
          primaryStatutoryError = result.errorMessage;
        }
      } catch (err: unknown) {
        if (i === 0) {
          primaryStatutoryFailed = true;
          primaryStatutoryError =
            (err as Error)?.message || 'Primary statutory registry query failed';
        }
      }
    }

    // If primary statutory registry failed and no secondary provider matched,
    // preserve service unavailable status so verdict engine does not falsely report 'not_found'
    if (primaryStatutoryFailed) {
      return {
        providerId: 'provider-registry-statutory',
        providerName: 'NAFDAC Statutory Registry Records',
        status: 'unavailable',
        checkedAt: new Date().toISOString(),
        latencyMs: 0,
        sourceCoverage: 'partial',
        errorMessage:
          primaryStatutoryError || 'Statutory registry service unavailable or timed out.',
      };
    }

    // Primary registry completed cleanly and no match was found
    return {
      providerId: 'provider-registry-none',
      providerName: 'NAFDAC Official Registries',
      status: 'not_found',
      checkedAt: new Date().toISOString(),
      latencyMs: 0,
      sourceCoverage: 'partial',
    };
  }

  /**
   * End-to-end Verification: Gathers evidence from all providers and executes
   * deterministic verdict engine.
   */
  async verify(
    request: VerificationRequest,
    evalOptions?: VerdictEvaluationOptions
  ): Promise<CombinedVerdictResult & { evidence: AggregatedVerificationEvidence }> {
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
        manufacturer: rec.manufacturer,
        category: rec.category,
        status: rec.status,
        sourceCoverage: evidence.registrationResult.sourceCoverage,
        recordCompleteness: 'complete',
        sourceId: rec.sourceId,
        sourceName: rec.sourceName,
        sourceUrl: rec.sourceUrl,
        retrievedAt: rec.retrievedAt,
        lastVerifiedAt: rec.retrievedAt,
        registeredUntil: rec.registeredUntil,
        isExpired: rec.isExpired,
        fieldProvenance: rec.fieldProvenance,
        evidenceClassification: rec.evidenceClassification,
        isProductionEligible: rec.evidenceClassification === 'independently_verified_official',
      };
    }

    const regNo = request.registrationNumber?.trim() || '';
    const isNumberConfirmed = Boolean(regNo && request.isNumberConfirmedByUser);

    const verdictResult = evaluateVerdict(
      {
        registrationNumber: regNo,
        isNumberConfirmedByUser: isNumberConfirmed,
        brand: request.brand || '',
        productName: request.productName || '',
        manufacturer: request.manufacturer,
        isIdentityConfirmedByUser: Boolean(request.isIdentityConfirmedByUser),
        category: request.category || 'other',
        medicineStrength: request.medicineStrength,
        isStrengthConfirmedByUser: request.isStrengthConfirmedByUser,
        batchNumber: request.batchNumber,
        expiryDate: request.expiryDate,
        manufactureDate: request.manufactureDate,
        isManuallyEntered: request.isManuallyEntered,
        barcodeData: request.barcodeData,
        authenticationCode: request.authenticationCode,
      },
      matchedAlertEvidence,
      registryRecordEvidence,
      {
        ...evalOptions,
        lookupFailedOrTimedOut: evidence.registrationResult?.status === 'unavailable',
        authenticationResult: evidence.authenticationResult,
        traceabilityResult: evidence.traceabilityResult,
        isBrandOnlyAlert: evidence.alertResult?.status === 'brand_advisory_only',
      }
    );

    return {
      ...verdictResult,
      evidence,
    };
  }
}
