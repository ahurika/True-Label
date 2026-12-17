/**
 * ============================================================================
 * TRUELABEL ADAPTER: NAFDAC iRIMS PUBLIC VERIFICATION SERVICE
 * Official URL: https://services.nafdac.gov.ng/
 * Public Verify Endpoint (observed unauthenticated endpoint):
 *   GET https://services.nafdac.gov.ng/api/publicaccess/verifyProductRegistration?registration_no=...
 * ============================================================================
 */

import { z } from 'zod';
import {
  IProductRegistrationProvider,
  NAFDAC_LIVE_LOOKUP,
  RegistrationLookupQuery,
  RegistrationProviderResult,
  VerifiedProductRecord,
} from './types';
import { ProductCategory } from '../types';
import { normalizeRegistrationNumber } from '../normalization';
import {
  CACHE_TTL_SECONDS,
  checkSourceRateLimit,
  fetchWithRetry,
  getCachedVerification,
  setCachedVerification,
} from '@/lib/server/verification-cache';

const IrimsPublicResponseSchema = z.object({
  success: z.boolean(),
  status: z.enum(['valid', 'not_found', 'expired', 'invalid', 'suspended']).or(z.string()),
  message: z.string().optional(),
  data: z
    .object({
      registration_no: z.string().nullable().optional(),
      brand_name: z.string().nullable().optional(),
      common_name: z.string().nullable().optional(),
      dosage_form: z.string().nullable().optional(),
      holder: z.string().nullable().optional(),
      registration_date: z.string().nullable().optional(),
      expiry_date: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});

export class NafdacIRIMSAdapter implements IProductRegistrationProvider {
  readonly id = 'provider-nafdac-irims';
  readonly name = 'NAFDAC iRIMS Public Product Verification';
  readonly coverage = 'partial' as const;
  readonly isLiveOfficialApi = false;
  readonly usesCuratedOfficialSources = false;

  private baseUrl: string;
  private timeoutMs: number;
  private customFetcher?: typeof fetch;
  private enableInTest: boolean;

  constructor(options?: {
    baseUrl?: string;
    timeoutMs?: number;
    fetcher?: typeof fetch;
    enableInTest?: boolean;
  }) {
    this.baseUrl =
      options?.baseUrl ||
      process.env.NAFDAC_IRIMS_BASE_URL ||
      'https://services.nafdac.gov.ng/api';
    this.timeoutMs = options?.timeoutMs ?? 5000;
    this.customFetcher = options?.fetcher;
    this.enableInTest = Boolean(options?.enableInTest);
  }

  private isLiveNetworkAllowed(): boolean {
    if (!NAFDAC_LIVE_LOOKUP) return false;
    if (this.customFetcher) return true;
    if (process.env.NODE_ENV !== 'test') return true;
    if (this.enableInTest || process.env.ENABLE_LIVE_PUBLIC_VERIFICATION_IN_TEST === 'true') {
      return true;
    }
    // Allow unit tests that explicitly stub global fetch via Vitest
    const f = globalThis.fetch as { mock?: unknown; isSinonProxy?: boolean } | undefined;
    return Boolean(f && (f.mock || f.isSinonProxy));
  }

  async lookupByNumber(
    regNo: string,
    category?: ProductCategory
  ): Promise<RegistrationProviderResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();
    const cleanInput = regNo.trim();
    const normInput = normalizeRegistrationNumber(cleanInput);

    if (!normInput) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'not_found',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: 'Registration number is missing or empty.',
      };
    }

    if (category === 'household') {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'not_found',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
      };
    }

    if (!this.isLiveNetworkAllowed()) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: 'Live iRIMS public network lookup disabled in offline test run.',
      };
    }

    const cacheKey = `tl:irims:nrn:${normInput}`;
    const cached = await getCachedVerification<RegistrationProviderResult>(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ...cached.value,
        cached: true,
        cacheExpiresAt: cached.expiresAt,
        latencyMs: Date.now() - startTime,
      };
    }

    const rl = await checkSourceRateLimit('nafdac-irims', 20);
    if (!rl.allowed) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: 'NAFDAC iRIMS lookup rate limit reached temporarily.',
      };
    }

    const normalizedBase = this.baseUrl.replace(/\/+$/, '');
    const url = `${normalizedBase}/publicaccess/verifyProductRegistration?registration_no=${encodeURIComponent(
      cleanInput
    )}`;

    try {
      const res = this.customFetcher
        ? await this.customFetcher(url, {
            method: 'GET',
            headers: { Accept: 'application/json', 'User-Agent': 'TrueLabel-Verification/4.1' },
          })
        : await fetchWithRetry(
            url,
            {
              method: 'GET',
              headers: { Accept: 'application/json', 'User-Agent': 'TrueLabel-Verification/4.1' },
            },
            { timeoutMs: this.timeoutMs, maxRetries: 1, allowedHosts: ['services.nafdac.gov.ng'] }
          );

      if (!res.ok) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
          errorMessage: `NAFDAC iRIMS returned HTTP ${res.status}.`,
        };
      }

      const rawJson: unknown = await res.json();
      const parsed = IrimsPublicResponseSchema.safeParse(rawJson);
      if (!parsed.success) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
          errorMessage: 'Unexpected response format from NAFDAC iRIMS public verification service.',
        };
      }

      const payload = parsed.data;
      if (payload.status === 'not_found' || !payload.data) {
        const notFoundRes: RegistrationProviderResult = {
          providerId: this.id,
          providerName: this.name,
          status: 'not_found',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
        };
        await setCachedVerification(cacheKey, notFoundRes, CACHE_TTL_SECONDS.REGISTRY_NEGATIVE);
        return notFoundRes;
      }

      const record = this.mapPayloadToRecord(
        payload,
        cleanInput,
        checkedAt,
        normalizedBase,
        category
      );

      const matchedRes: RegistrationProviderResult = {
        providerId: this.id,
        providerName: this.name,
        status: 'matched',
        record,
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
      };

      await setCachedVerification(cacheKey, matchedRes, CACHE_TTL_SECONDS.REGISTRY_POSITIVE);
      return matchedRes;
    } catch (err: unknown) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage:
          (err as Error)?.name === 'AbortError'
            ? 'NAFDAC iRIMS verification timed out.'
            : (err as Error)?.message || 'NAFDAC iRIMS verification could not be reached.',
      };
    }
  }

  mapPayloadToRecord(
    payload: z.infer<typeof IrimsPublicResponseSchema>,
    cleanInput: string,
    checkedAt: string,
    normalizedBase: string = this.baseUrl.replace(/\/+$/, ''),
    category?: ProductCategory
  ): VerifiedProductRecord {
    const d = payload.data || {};
    const expiryIso = d.expiry_date || undefined;
    const statusLower = payload.status.toLowerCase();
    const isExpired =
      statusLower === 'expired' ||
      statusLower === 'invalid' ||
      statusLower === 'suspended' ||
      (expiryIso ? new Date(expiryIso) < new Date() : false);

    const regStatus =
      statusLower === 'valid' && !isExpired ? ('active' as const) : ('inactive' as const);

    return {
      registrationNumber: d.registration_no || cleanInput,
      productName: d.common_name || d.brand_name || '',
      brand: d.brand_name || undefined,
      applicant: d.holder || undefined,
      manufacturer: undefined,
      category: category || 'other',
      status: regStatus,
      registeredUntil: expiryIso,
      isExpired,
      dosageForm: d.dosage_form || undefined,
      sourceId: 'src-nafdac-irims-public',
      sourceName: 'NAFDAC iRIMS Public Verification Portal',
      sourceUrl: `${normalizedBase}/publicaccess/verifyProductRegistration?registration_no=${encodeURIComponent(
        d.registration_no || cleanInput
      )}`,
      retrievedAt: checkedAt,
      verifiedAt: checkedAt,
      verifiedBy: 'nafdac-irims-live-portal',
      evidenceClassification: 'independently_verified_official',
      isOfficialSource: true,
      fieldProvenance: {
        portal: 'NAFDAC iRIMS (https://services.nafdac.gov.ng/)',
        endpoint: 'publicaccess/verifyProductRegistration',
        registrationNumber: d.registration_no || cleanInput,
        productName: d.common_name || d.brand_name || 'Official iRIMS entry',
        applicant: d.holder || 'Registered Holder (NAFDAC iRIMS)',
        registrationNo: d.registration_no || cleanInput,
        status: payload.status,
        retrievedAt: checkedAt,
      },
    };
  }

  async searchByName(query: RegistrationLookupQuery): Promise<RegistrationProviderResult> {
    if (query.registrationNumber) {
      return this.lookupByNumber(query.registrationNumber, query.category);
    }

    return {
      providerId: this.id,
      providerName: this.name,
      status: 'unavailable',
      checkedAt: new Date().toISOString(),
      latencyMs: 0,
      sourceCoverage: this.coverage,
      errorMessage: 'Public NAFDAC iRIMS lookup requires a NAFDAC registration number.',
    };
  }
}

export { NafdacIRIMSAdapter as NafdacIrimsProvider };
