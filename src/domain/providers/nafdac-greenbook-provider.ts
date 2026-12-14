/**
 * ============================================================================
 * TRUELABEL DOMAIN: NAFDAC GREEN BOOK REGISTRATION PROVIDER
 * Live adapter for official NAFDAC Green Book (Registered Human Medicines).
 * Portal: https://greenbook.nafdac.gov.ng/
 * ============================================================================
 */

import {
  IProductRegistrationProvider,
  RegistrationLookupQuery,
  RegistrationProviderResult,
  VerifiedProductRecord,
} from './types';
import { ProductCategory } from '../types';
import { normalizeRegistrationNumber } from '../normalization';

export interface GreenBookApiItem {
  id?: string;
  nrn?: string;
  registrationNumber?: string;
  productName?: string;
  name?: string;
  brandName?: string;
  brand?: string;
  manufacturer?: string;
  applicant?: string;
  isActive?: boolean;
  expiryDate?: string;
  registeredUntil?: string;
  dosageForm?: string;
  activeIngredients?: string;
  registeredDate?: string;
}

export class NafdacGreenbookProvider implements IProductRegistrationProvider {
  readonly id = 'provider-nafdac-greenbook';
  readonly name = 'NAFDAC Green Book (Official Registered Medicines)';
  readonly coverage = 'partial' as const;
  readonly isLiveOfficialApi = false;
  readonly usesCuratedOfficialSources = false;

  private baseUrl: string;
  private apiKey?: string;
  private isConfigured: boolean;
  private timeoutMs: number;

  constructor(options?: { baseUrl?: string; apiKey?: string; timeoutMs?: number }) {
    this.baseUrl =
      options?.baseUrl ||
      process.env.NAFDAC_GREENBOOK_BASE_URL ||
      'https://greenbook.nafdac.gov.ng';
    this.apiKey = options?.apiKey || process.env.NAFDAC_GREENBOOK_API_KEY;
    this.isConfigured = Boolean(this.apiKey || process.env.NAFDAC_GREENBOOK_API_ENABLED === 'true');
    this.timeoutMs = options?.timeoutMs || 4000;
  }

  async lookupByNumber(
    regNo: string,
    category?: ProductCategory
  ): Promise<RegistrationProviderResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();

    const normInput = normalizeRegistrationNumber(regNo);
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

    // Only applies to human medicines
    if (category && category !== 'medicine' && category !== 'other') {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'not_found',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
      };
    }

    // If official machine-readable API access is not configured, report unavailable without throwing or scraping
    if (!this.isConfigured) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage:
          'Official Green Book machine-readable API access is not configured. Local statutory records used.',
      };
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

      // Attempt live query to Green Book API / search endpoint
      const searchUrl = `${this.baseUrl}/api/v1/search?q=${encodeURIComponent(normInput)}`;
      let response: Response;

      try {
        response = await fetch(searchUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/json, text/plain, */*',
            'User-Agent': 'TrueLabel-Verification-Engine/4.0',
          },
          signal: controller.signal,
        });
      } catch {
        // Portal offline or network failure
        clearTimeout(timeout);
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
          errorMessage: 'NAFDAC Green Book server did not respond or connection was refused.',
        };
      }

      clearTimeout(timeout);

      if (!response.ok) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
          errorMessage: `Green Book portal returned HTTP ${response.status}`,
        };
      }

      const data = await response.json();
      if (!data || !data.results || data.results.length === 0) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'not_found',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
        };
      }

      const item = data.results[0];
      const verifiedRecord: VerifiedProductRecord = {
        registrationNumber: item.nrn || item.registrationNumber || normInput,
        productName: item.productName || item.name || '',
        brand: item.brandName || item.brand || undefined,
        manufacturer: item.manufacturer || undefined,
        applicant: item.applicant || undefined,
        category: 'medicine',
        status: item.isActive === false ? 'inactive' : 'active',
        registeredUntil: item.expiryDate || item.registeredUntil,
        isExpired: item.expiryDate ? new Date(item.expiryDate) < new Date() : false,
        dosageForm: item.dosageForm,
        activeIngredients: item.activeIngredients,
        sourceId: 'src-drugs-greenbook-live',
        sourceName: 'NAFDAC Green Book Live Portal',
        sourceUrl: `${this.baseUrl}/products/details/${item.id || ''}`,
        retrievedAt: checkedAt,
        evidenceClassification: 'independently_verified_official',
        isOfficialSource: true,
        fieldProvenance: {
          portal: 'NAFDAC Green Book (https://greenbook.nafdac.gov.ng/)',
          nrn: item.nrn || normInput,
          registeredAt: item.registeredDate || '',
        },
      };

      return {
        providerId: this.id,
        providerName: this.name,
        status: 'matched',
        record: verifiedRecord,
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
      };
    } catch (err: unknown) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: (err as Error)?.message || 'Green Book lookup error',
      };
    }
  }

  async searchByName(
    query: RegistrationLookupQuery
  ): Promise<RegistrationProviderResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();

    const searchTerm = query.productName || query.brand || query.manufacturer || '';
    if (!searchTerm.trim()) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'not_found',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: 'Product name or brand required for Green Book search',
      };
    }

    // If official machine-readable API access is not configured, report unavailable without throwing or scraping
    if (!this.isConfigured) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage:
          'Official Green Book machine-readable API access is not configured. Local statutory records used.',
      };
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

      const searchUrl = `${this.baseUrl}/api/v1/search?q=${encodeURIComponent(searchTerm)}`;
      let response: Response;

      try {
        response = await fetch(searchUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': 'TrueLabel-Verification-Engine/4.0',
          },
          signal: controller.signal,
        });
      } catch {
        clearTimeout(timeout);
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
          errorMessage: 'Green Book search connection timed out',
        };
      }

      clearTimeout(timeout);

      if (!response.ok) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
          errorMessage: `Green Book search returned HTTP ${response.status}`,
        };
      }

      const data = await response.json();
      const results: GreenBookApiItem[] = data.results || [];
      if (results.length === 0) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'not_found',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
        };
      }

      const records: VerifiedProductRecord[] = results.map((item) => ({
        registrationNumber: item.nrn || item.registrationNumber || '',
        productName: item.productName || item.name || '',
        brand: item.brandName || item.brand,
        manufacturer: item.manufacturer,
        applicant: item.applicant,
        category: 'medicine',
        status: item.isActive === false ? 'inactive' : 'active',
        registeredUntil: item.expiryDate,
        isExpired: item.expiryDate ? new Date(item.expiryDate) < new Date() : false,
        sourceId: 'src-drugs-greenbook-live',
        sourceName: 'NAFDAC Green Book Live Portal',
        sourceUrl: `${this.baseUrl}/products/details/${item.id || ''}`,
        retrievedAt: checkedAt,
        evidenceClassification: 'independently_verified_official',
        isOfficialSource: true,
        fieldProvenance: { portal: 'NAFDAC Green Book' },
      }));

      return {
        providerId: this.id,
        providerName: this.name,
        status: 'matched',
        record: records[0],
        similarRecords: records.slice(1),
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
      };
    } catch (err: unknown) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: (err as Error)?.message || 'Green Book search error',
      };
    }
  }
}
