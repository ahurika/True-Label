/**
 * ============================================================================
 * TRUELABEL ADAPTER: NAFDAC GREEN BOOK PUBLIC PORTAL
 * Queries official NAFDAC Green Book (Registered Human Medicines & Related Products).
 * Official Website: https://greenbook.nafdac.gov.ng/
 * robots.txt: Disallow is empty; public search operates without login or CAPTCHA.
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

const GreenBookRowSchema = z.object({
  product_id: z.union([z.number(), z.string()]).optional(),
  product_name: z.string().optional().default(''),
  NAFDAC: z.string().nullable().optional(),
  strength: z.string().nullable().optional(),
  approval_date: z.string().nullable().optional(),
  expiry_date: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  composition: z.string().nullable().optional(),
  product_description: z.string().nullable().optional(),
  ingredient: z
    .object({
      ingredient_name: z.string().nullable().optional(),
      synonym: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  form: z
    .object({
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  route: z
    .object({
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  applicant: z
    .object({
      id: z.union([z.number(), z.string()]).optional(),
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  manufacturer: z
    .object({
      id: z.union([z.number(), z.string()]).optional(),
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  product_category: z
    .object({
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  ingredient_name: z.string().nullable().optional(),
  form_name: z.string().nullable().optional(),
  applicant_name: z.string().nullable().optional(),
  manufacturer_name: z.string().nullable().optional(),
  category_name: z.string().nullable().optional(),
});

const GreenBookResponseSchema = z.object({
  draw: z.union([z.number(), z.string()]).optional(),
  recordsTotal: z.number().optional(),
  recordsFiltered: z.number().optional(),
  data: z.array(GreenBookRowSchema).default([]),
});

function cleanGreenBookText(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/[#*]/g, '')
    .replace(/\(check description\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapGreenBookCategory(categoryName?: string | null, fallback?: ProductCategory): ProductCategory {
  const c = (categoryName || '').toLowerCase();
  if (c.includes('drug') || c.includes('vaccine') || c.includes('biologic')) return 'medicine';
  if (c.includes('device')) return 'device';
  if (c.includes('herbal') || c.includes('nutraceutical')) return 'herbal';
  if (c.includes('disinfectant')) return 'household';
  return fallback || 'medicine';
}

export class NafdacGreenbookProvider implements IProductRegistrationProvider {
  readonly id = 'provider-nafdac-greenbook';
  readonly name = 'NAFDAC Green Book Public Portal (Registered Medicines)';
  readonly coverage = 'partial' as const;
  /** Public DataTables web interface — not a licensed partner REST API */
  readonly isLiveOfficialApi = false;
  readonly usesCuratedOfficialSources = false;

  private baseUrl: string;
  private timeoutMs: number;
  private customFetcher?: typeof fetch;
  private enableInTest: boolean;
  private publicEnabled: boolean;

  constructor(options?: {
    baseUrl?: string;
    apiKey?: string;
    timeoutMs?: number;
    fetcher?: typeof fetch;
    enableInTest?: boolean;
  }) {
    this.baseUrl =
      options?.baseUrl ||
      process.env.NAFDAC_GREENBOOK_BASE_URL ||
      'https://greenbook.nafdac.gov.ng';
    this.timeoutMs = options?.timeoutMs || 5000;
    this.customFetcher = options?.fetcher;
    this.enableInTest = Boolean(options?.enableInTest);
    this.publicEnabled = process.env.NAFDAC_GREENBOOK_PUBLIC_ENABLED !== 'false';
  }

  private isLiveLookupAllowed(): boolean {
    if (!NAFDAC_LIVE_LOOKUP) return false;
    if (!this.publicEnabled) return false;
    if (this.customFetcher) return true;
    if (process.env.NODE_ENV !== 'test') return true;
    if (this.enableInTest || process.env.ENABLE_LIVE_PUBLIC_VERIFICATION_IN_TEST === 'true') {
      return true;
    }
    const f = globalThis.fetch as { mock?: unknown; isSinonProxy?: boolean } | undefined;
    return Boolean(f && (f.mock || f.isSinonProxy));
  }

  /**
   * Maps a validated Green Book row into a VerifiedProductRecord.
   * Strictly separates Applicant Name (Marketing Authorization Holder) from physical Manufacturer,
   * and preserves "Ongoing Renewal" as 'ongoing_renewal' (never silently converted to 'active' or 'expired').
   */
  public mapRowToRecord(
    row: z.infer<typeof GreenBookRowSchema>,
    checkedAt: string,
    fallbackRegNo: string,
    fallbackCategory?: ProductCategory
  ): VerifiedProductRecord {
    const nrn = (row.NAFDAC || fallbackRegNo || '').trim();
    const productName = cleanGreenBookText(row.product_name);
    const applicantName = cleanGreenBookText(row.applicant?.name || row.applicant_name);
    const explicitManufacturerName = cleanGreenBookText(
      row.manufacturer?.name || row.manufacturer_name
    );
    const ingredientName = cleanGreenBookText(row.ingredient?.ingredient_name || row.ingredient_name);
    const dosageForm = cleanGreenBookText(row.form?.name || row.form_name);
    const roa = cleanGreenBookText(row.route?.name);
    const strength = cleanGreenBookText(row.strength);
    const statusText = (row.status || '').trim().toLowerCase();
    const expiryIso = row.expiry_date || undefined;

    const isOngoingRenewal =
      statusText.includes('ongoing renewal') || statusText === 'ongoing_renewal';
    const isExplicitlyInactive =
      statusText.includes('expired') ||
      statusText.includes('cancelled') ||
      statusText.includes('revoked') ||
      statusText.includes('suspended') ||
      statusText.includes('withdrawn') ||
      statusText.includes('inactive');
    const dateExpired =
      expiryIso && !isOngoingRenewal ? new Date(expiryIso) < new Date() : false;

    const isExpired = isExplicitlyInactive || dateExpired;
    const regStatus = isExpired
      ? ('inactive' as const)
      : isOngoingRenewal
        ? ('ongoing_renewal' as const)
        : statusText === 'active' || statusText === 'registered' || statusText === 'approved'
          ? ('active' as const)
          : ('unknown' as const);

    const fieldProvenance: Record<string, string> = {
      portal: 'NAFDAC Green Book (https://greenbook.nafdac.gov.ng/)',
      registrationNumber: nrn || fallbackRegNo,
      productName: productName || 'Official Green Book entry',
      nrn,
      approvalDate: row.approval_date || '',
      expiryDate: row.expiry_date || '',
      portalStatus: row.status || '',
      roa,
      retrievedAt: checkedAt,
    };
    if (applicantName) {
      fieldProvenance.applicant = applicantName;
    }
    if (explicitManufacturerName) {
      fieldProvenance.manufacturer = explicitManufacturerName;
    }

    return {
      registrationNumber: nrn,
      productName,
      applicant: applicantName || undefined,
      manufacturer: explicitManufacturerName || undefined,
      category: mapGreenBookCategory(row.product_category?.name || row.category_name, fallbackCategory),
      status: regStatus,
      registeredUntil: expiryIso,
      isExpired,
      dosageForm: dosageForm || undefined,
      activeIngredients: ingredientName || undefined,
      strength: strength || undefined,
      sourceId: 'src-drugs-greenbook-live',
      sourceName: 'NAFDAC Green Book Public Portal',
      sourceUrl: row.product_id
        ? `${this.baseUrl.replace(/\/+$/, '')}/products/details/${row.product_id}`
        : `${this.baseUrl.replace(/\/+$/, '')}/products/details/${encodeURIComponent(nrn || 'lookup')}`,
      retrievedAt: checkedAt,
      verifiedAt: checkedAt,
      verifiedBy: 'nafdac-greenbook-live-portal',
      evidenceClassification: 'independently_verified_official',
      isOfficialSource: true,
      fieldProvenance,
    };
  }

  private async queryPublicGreenBook(searchTerm: string): Promise<z.infer<typeof GreenBookResponseSchema>> {
    const params = new URLSearchParams({
      draw: '1',
      start: '0',
      length: '8',
      'search[value]': searchTerm,
      'columns[0][data]': 'product_name',
      'columns[5][data]': 'NAFDAC',
    });

    const url = `${this.baseUrl.replace(/\/+$/, '')}/?${params.toString()}`;
    const init: RequestInit = {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': 'TrueLabel-Verification/4.1',
      },
    };

    const res = this.customFetcher
      ? await this.customFetcher(url, init)
      : await fetchWithRetry(url, init, {
          timeoutMs: this.timeoutMs,
          maxRetries: 1,
          allowedHosts: ['greenbook.nafdac.gov.ng'],
        });

    if (!res.ok) {
      throw new Error(`HTTP_${res.status}`);
    }

    const ct = res.headers.get('content-type') || '';
    if (ct && !ct.includes('json') && !ct.includes('javascript')) {
      throw new Error('NON_JSON_RESPONSE');
    }

    const json: unknown = await res.json();
    const parsed = GreenBookResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error('MALFORMED_GREENBOOK_SCHEMA');
    }
    return parsed.data;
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
        errorMessage: 'Invalid registration number',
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

    if (!this.isLiveLookupAllowed()) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage:
          'Official Green Book machine-readable API access is not configured in offline test mode.',
      };
    }

    const cacheKey = `tl:greenbook:nrn:${normInput}`;
    const cached = await getCachedVerification<RegistrationProviderResult>(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ...cached.value,
        cached: true,
        cacheExpiresAt: cached.expiresAt,
        latencyMs: Date.now() - startTime,
      };
    }

    const rl = await checkSourceRateLimit('nafdac-greenbook', 20);
    if (!rl.allowed) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: 'NAFDAC Green Book query rate limit reached temporarily.',
      };
    }

    try {
      const payload = await this.queryPublicGreenBook(cleanInput);
      const exactRow = payload.data.find(
        (row) => normalizeRegistrationNumber(row.NAFDAC || '') === normInput
      );

      if (!exactRow) {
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

      const record = this.mapRowToRecord(exactRow, checkedAt, cleanInput, category);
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
      const msg = (err as Error)?.message || 'Green Book lookup error';
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage:
          (err as Error)?.name === 'AbortError'
            ? 'NAFDAC Green Book portal timed out.'
            : `NAFDAC Green Book portal unavailable (${msg}).`,
      };
    }
  }

  async searchByName(query: RegistrationLookupQuery): Promise<RegistrationProviderResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();

    if (query.registrationNumber) {
      return this.lookupByNumber(query.registrationNumber, query.category);
    }

    const searchTerm = (query.productName || query.brand || query.manufacturer || '').trim();
    if (!searchTerm) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'not_found',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: 'Product name, brand, or applicant required for Green Book search.',
      };
    }

    if (!this.isLiveLookupAllowed()) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage:
          'Official Green Book machine-readable API access is not configured in offline test mode.',
      };
    }

    const cacheKey = `tl:greenbook:name:${searchTerm.toLowerCase()}`;
    const cached = await getCachedVerification<RegistrationProviderResult>(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ...cached.value,
        cached: true,
        cacheExpiresAt: cached.expiresAt,
        latencyMs: Date.now() - startTime,
      };
    }

    const rl = await checkSourceRateLimit('nafdac-greenbook', 20);
    if (!rl.allowed) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: 'NAFDAC Green Book search rate limit reached temporarily.',
      };
    }

    try {
      const payload = await this.queryPublicGreenBook(searchTerm);
      if (payload.data.length === 0) {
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

      const records = payload.data.map((row) =>
        this.mapRowToRecord(row, checkedAt, row.NAFDAC || '', query.category)
      );
      const matchedRes: RegistrationProviderResult = {
        providerId: this.id,
        providerName: this.name,
        status: 'matched',
        record: records[0],
        similarRecords: records.slice(1),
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
        errorMessage: (err as Error)?.message || 'Green Book search failed.',
      };
    }
  }
}

export { NafdacGreenbookProvider as NafdacGreenbookAdapter };
