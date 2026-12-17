/**
 * ============================================================================
 * TRUELABEL DOMAIN: STATUTORY REGISTRY PROVIDER
 * Resolves product registration against Neon DB and curated NAFDAC registries.
 * Supports exact registration number lookup and product name/applicant search.
 * ============================================================================
 */

import { createHash } from 'crypto';
import {
  IProductRegistrationProvider,
  RegistrationLookupQuery,
  RegistrationProviderResult,
  VerifiedProductRecord,
} from './types';
import { ProductCategory } from '../types';
import { normalizeRegistrationNumber, normalizeText } from '../normalization';
import {
  CACHE_TTL_SECONDS,
  getCachedVerification,
  setCachedVerification,
} from '@/lib/server/verification-cache';
import {
  findRegistryRecordDetailed,
  searchRegistryRecordsByNameDetailed,
} from '@/lib/db/repository';

export class StatutoryRegistryProvider implements IProductRegistrationProvider {
  readonly id = 'provider-statutory-registry';
  readonly name = 'NAFDAC Statutory Registry Records (Neon / Curated Gazettes)';
  readonly coverage = 'partial' as const;
  readonly isLiveOfficialApi = false;
  readonly usesCuratedOfficialSources = true;

  async lookupByNumber(
    regNo: string,
    category?: ProductCategory
  ): Promise<RegistrationProviderResult> {
    const normInput = normalizeRegistrationNumber(regNo);
    if (!normInput || process.env.NODE_ENV === 'test') {
      return this.lookupByNumberUncached(regNo, category);
    }
    const cacheKey = `tl:registry:statutory:${createHash('sha256')
      .update(`${normInput}:${category || 'all'}`)
      .digest('hex')}`;
    const cached = await getCachedVerification<RegistrationProviderResult>(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ...cached.value,
        cached: true,
        cacheExpiresAt: cached.expiresAt,
      };
    }
    const result = await this.lookupByNumberUncached(regNo, category);
    if (result.status === 'matched' || result.status === 'not_found') {
      await setCachedVerification(
        cacheKey,
        result,
        result.status === 'matched'
          ? CACHE_TTL_SECONDS.REGISTRY_POSITIVE
          : CACHE_TTL_SECONDS.REGISTRY_NEGATIVE
      );
    }
    return result;
  }

  private async lookupByNumberUncached(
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
        errorMessage: 'Registration number is blank or invalid.',
      };
    }

    try {
      const lookup = await findRegistryRecordDetailed(regNo, category);

      if (lookup.lookupFailedOrTimedOut) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
          errorMessage: 'Database connection failed or timed out.',
        };
      }

      if (!lookup.record) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'not_found',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
        };
      }

      const rec = lookup.record;
      const verifiedRecord: VerifiedProductRecord = {
        registrationNumber: rec.registrationNumber,
        productName: rec.productName,
        brand: rec.brand,
        manufacturer: rec.manufacturer,
        applicant: rec.applicant,
        category: rec.category,
        status: rec.status,
        registeredUntil: rec.registeredUntil,
        isExpired: rec.isExpired,
        sourceId: rec.sourceId,
        sourceName: rec.sourceName || 'NAFDAC Statutory Registry',
        sourceUrl: rec.sourceUrl,
        retrievedAt: rec.retrievedAt || checkedAt,
        verifiedAt: rec.verifiedAt,
        verifiedBy: rec.verifiedBy,
        evidenceClassification: rec.evidenceClassification || 'independently_verified_official',
        isOfficialSource: true,
        fieldProvenance: rec.fieldProvenance || {},
      };

      return {
        providerId: this.id,
        providerName: this.name,
        status: 'matched',
        record: verifiedRecord,
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: rec.sourceCoverage || this.coverage,
      };
    } catch (err: unknown) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: (err as Error)?.message || 'Unexpected lookup failure',
      };
    }
  }

  async searchByName(
    query: RegistrationLookupQuery
  ): Promise<RegistrationProviderResult> {
    const searchKey = createHash('sha256')
      .update(
        JSON.stringify([
          query.productName?.trim().toLowerCase() || '',
          query.brand?.trim().toLowerCase() || '',
          query.manufacturer?.trim().toLowerCase() || '',
          query.category || 'all',
        ])
      )
      .digest('hex');
    if (process.env.NODE_ENV !== 'test') {
      const cacheKey = `tl:registry:statutory:search:${searchKey}`;
      const cached = await getCachedVerification<RegistrationProviderResult>(cacheKey);
      if (cached.hit && cached.value) {
        return {
          ...cached.value,
          cached: true,
          cacheExpiresAt: cached.expiresAt,
        };
      }
      const result = await this.searchByNameUncached(query);
      if (result.status === 'matched' || result.status === 'not_found') {
        await setCachedVerification(
          cacheKey,
          result,
          result.status === 'matched'
            ? CACHE_TTL_SECONDS.REGISTRY_POSITIVE
            : CACHE_TTL_SECONDS.REGISTRY_NEGATIVE
        );
      }
      return result;
    }
    return this.searchByNameUncached(query);
  }

  private async searchByNameUncached(
    query: RegistrationLookupQuery
  ): Promise<RegistrationProviderResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();

    const normName = query.productName ? normalizeText(query.productName) : '';
    const normBrand = query.brand ? normalizeText(query.brand) : '';
    const normMfr = query.manufacturer ? normalizeText(query.manufacturer) : '';

    if (!normName && !normBrand && !normMfr && !query.registrationNumber) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'not_found',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: 'At least one search term (product name, brand, or manufacturer) is required.',
      };
    }

    // If registration number is provided, perform primary lookup by number
    if (query.registrationNumber) {
      return this.lookupByNumber(query.registrationNumber, query.category);
    }

    try {
      const searchResult = await searchRegistryRecordsByNameDetailed({
        productName: query.productName,
        brand: query.brand,
        manufacturer: query.manufacturer,
        category: query.category,
      });

      if (searchResult.lookupFailedOrTimedOut) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
          errorMessage: 'Database connection failed or timed out.',
        };
      }

      if (!searchResult.record) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'not_found',
          checkedAt,
          latencyMs: Date.now() - startTime,
          sourceCoverage: this.coverage,
        };
      }

      const toVerifiedRecord = (rec: typeof searchResult.record): VerifiedProductRecord => ({
        registrationNumber: rec!.registrationNumber,
        productName: rec!.productName,
        brand: rec!.brand,
        manufacturer: rec!.manufacturer,
        applicant: rec!.applicant,
        category: rec!.category,
        status: rec!.status,
        registeredUntil: rec!.registeredUntil,
        isExpired: rec!.isExpired,
        sourceId: rec!.sourceId,
        sourceName: rec!.sourceName || 'NAFDAC Statutory Registry',
        sourceUrl: rec!.sourceUrl,
        retrievedAt: rec!.retrievedAt || checkedAt,
        verifiedAt: rec!.verifiedAt,
        verifiedBy: rec!.verifiedBy,
        evidenceClassification: rec!.evidenceClassification || 'unverified_record',
        isOfficialSource: true,
        fieldProvenance: rec!.fieldProvenance || {},
      });

      const bestMatch = toVerifiedRecord(searchResult.record);
      const similarRecords = searchResult.similarRecords.map((rec) => toVerifiedRecord(rec));

      return {
        providerId: this.id,
        providerName: this.name,
        status: 'matched',
        record: bestMatch,
        similarRecords,
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: bestMatch.isExpired ? 'partial' : this.coverage,
      };
    } catch (err: unknown) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        sourceCoverage: this.coverage,
        errorMessage: (err as Error)?.message || 'Search execution error',
      };
    }
  }
}
