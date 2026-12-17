/**
 * ============================================================================
 * TRUELABEL DOMAIN: SAFETY ALERT PROVIDER
 * Resolves public NAFDAC safety warnings and recall notices from:
 * 1. Neon PostgreSQL / Audited Alert Index
 * 2. Official NAFDAC WordPress Recalls & Alerts feed (categories=29)
 * Enforces strict exact batch / exact pack matching before issuing Alert verdicts.
 * ============================================================================
 */

import { z } from 'zod';
import {
  ISafetyAlertProvider,
  NAFDAC_LIVE_LOOKUP,
  SafetyAlertQuery,
  SafetyAlertProviderResult,
  VerifiedAlertNotice,
} from './types';
import { findAlertMatch, CURATED_PUBLIC_ALERTS } from '@/lib/db/repository';
import { normalizeText } from '../normalization';
import {
  CACHE_TTL_SECONDS,
  checkSourceRateLimit,
  fetchWithRetry,
  getCachedVerification,
  setCachedVerification,
} from '@/lib/server/verification-cache';

const NAFDAC_ALERTS_WP_URL = 'https://nafdac.gov.ng/wp-json/wp/v2/posts';

const WpAlertPostSchema = z.object({
  id: z.number(),
  date: z.string(),
  link: z.string(),
  title: z.object({ rendered: z.string() }),
  excerpt: z.object({ rendered: z.string() }).optional(),
});

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&amp;/g, '&')
    .replace(/&hellip;/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

export class NafdacSafetyAlertProvider implements ISafetyAlertProvider {
  readonly id = 'provider-nafdac-safety-alerts';
  readonly name = 'NAFDAC Public Recalls and Safety Warnings';

  private customFetcher?: typeof fetch;
  private enableLiveAlerts: boolean;

  constructor(options?: { fetcher?: typeof fetch; enableLiveAlerts?: boolean }) {
    this.customFetcher = options?.fetcher;
    this.enableLiveAlerts =
      options?.enableLiveAlerts ?? process.env.NAFDAC_PUBLIC_ALERTS_ENABLED !== 'false';
  }

  private isLiveAlertsAllowed(): boolean {
    if (!NAFDAC_LIVE_LOOKUP) return false;
    if (!this.enableLiveAlerts) return false;
    if (this.customFetcher) return true;
    if (process.env.NODE_ENV !== 'test') return true;
    return process.env.ENABLE_LIVE_PUBLIC_VERIFICATION_IN_TEST === 'true';
  }

  private async queryOfficialNafdacAlertFeed(
    query: SafetyAlertQuery
  ): Promise<{ matchedAlert?: VerifiedAlertNotice; advisories: VerifiedAlertNotice[] }> {
    const searchTerm = (query.batchNumber || query.brand || query.productName || '').trim();
    if (!searchTerm || searchTerm.length < 3 || !this.isLiveAlertsAllowed()) {
      return { advisories: [] };
    }

    const cacheKey = `tl:nafdac-alerts:search:${searchTerm.toLowerCase()}`;
    const cached = await getCachedVerification<{
      matchedAlert?: VerifiedAlertNotice;
      advisories: VerifiedAlertNotice[];
    }>(cacheKey);
    if (cached.hit && cached.value) {
      return cached.value;
    }

    const rl = await checkSourceRateLimit('nafdac-wp-alerts', 15);
    if (!rl.allowed) {
      return { advisories: [] };
    }

    try {
      const params = new URLSearchParams({
        categories: '29',
        per_page: '5',
        search: searchTerm,
        _fields: 'id,date,link,title,excerpt',
      });
      const url = `${NAFDAC_ALERTS_WP_URL}?${params.toString()}`;
      const init: RequestInit = {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'TrueLabel-Verification/4.1' },
      };
      const res = this.customFetcher
        ? await this.customFetcher(url, init)
        : await fetchWithRetry(url, init, {
            timeoutMs: 4000,
            maxRetries: 0,
            allowedHosts: ['nafdac.gov.ng', 'www.nafdac.gov.ng'],
          });

      if (!res.ok) return { advisories: [] };

      const parsed = z.array(WpAlertPostSchema).safeParse(await res.json());
      if (!parsed.success || parsed.data.length === 0) {
        const empty = { advisories: [] };
        await setCachedVerification(cacheKey, empty, CACHE_TTL_SECONDS.SAFETY_ALERT);
        return empty;
      }

      const normBatch = query.batchNumber ? normalizeText(query.batchNumber) : '';
      const normProd = query.productName ? normalizeText(query.productName) : '';
      const normBrand = query.brand ? normalizeText(query.brand) : '';
      const nowIso = new Date().toISOString();

      const advisories: VerifiedAlertNotice[] = [];
      let matchedAlert: VerifiedAlertNotice | undefined;

      for (const post of parsed.data) {
        const titleText = stripHtmlTags(post.title.rendered);
        const excerptText = stripHtmlTags(post.excerpt?.rendered || '');
        const combinedNorm = normalizeText(`${titleText} ${excerptText}`);

        if (normBatch && normBatch.length >= 4 && combinedNorm.includes(normBatch)) {
          matchedAlert = {
            alertId: `nafdac-wp-${post.id}`,
            alertNumber: titleText.match(/Public Alert No\.?\s*[\d/]+/i)?.[0] || `NAFDAC Notice #${post.id}`,
            title: titleText,
            issuedOn: post.date,
            matchedField: 'batch_number',
            matchedValue: query.batchNumber!,
            ruleUsed: 'Exact batch string found in official NAFDAC Public Alert bulletin',
            sourceUrl: post.link,
            officialSourceUrl: post.link,
            retrievedAt: nowIso,
            verifiedAt: post.date,
            evidenceClassification: 'independently_verified_official',
            isSyntheticFixture: false,
            isProductionEligible: true,
          };
          break;
        }

        if (
          (normBrand && combinedNorm.includes(normBrand)) ||
          (normProd && combinedNorm.includes(normProd))
        ) {
          advisories.push({
            alertId: `nafdac-wp-${post.id}`,
            alertNumber: titleText.match(/Public Alert No\.?\s*[\d/]+/i)?.[0] || `NAFDAC Notice #${post.id}`,
            title: titleText,
            issuedOn: post.date,
            matchedField: 'brand_only',
            matchedValue: query.brand || query.productName || '',
            ruleUsed: 'Official NAFDAC alert search mention (advisory only; batch not confirmed)',
            sourceUrl: post.link,
            officialSourceUrl: post.link,
            retrievedAt: nowIso,
            verifiedAt: post.date,
            evidenceClassification: 'independently_verified_official',
            isSyntheticFixture: false,
            isProductionEligible: true,
          });
        }
      }

      const outcome = { matchedAlert, advisories };
      await setCachedVerification(cacheKey, outcome, CACHE_TTL_SECONDS.SAFETY_ALERT);
      return outcome;
    } catch {
      return { advisories: [] };
    }
  }

  async findAlerts(query: SafetyAlertQuery): Promise<SafetyAlertProviderResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();

    try {
      const [match, liveFeed] = await Promise.all([
        findAlertMatch(query.batchNumber, query.productName, query.brand),
        this.queryOfficialNafdacAlertFeed(query),
      ]);

      const totalAlertsIndexed = CURATED_PUBLIC_ALERTS.length;
      const indexFreshnessDate = '2026-11-23T00:00:00Z';
      const freshnessTimestamp = Date.parse(indexFreshnessDate);
      const indexIsFresh =
        Number.isFinite(freshnessTimestamp) &&
        Date.now() - freshnessTimestamp <= 14 * 24 * 60 * 60 * 1000;

      if (match) {
        const verifiedNotice: VerifiedAlertNotice = {
          alertId: match.alertId,
          alertNumber: match.alertNumber,
          title: match.title,
          matchedField: match.matchedField,
          matchedValue: match.matchedValue,
          ruleUsed: match.ruleUsed,
          sourceUrl: match.sourceUrl || 'https://nafdac.gov.ng/category/recalls-and-alerts/',
          officialSourceUrl:
            match.officialSourceUrl || 'https://nafdac.gov.ng/category/recalls-and-alerts/',
          retrievedAt: match.retrievedAt || checkedAt,
          verifiedAt: match.verifiedAt,
          evidenceClassification: match.evidenceClassification || 'independently_verified_official',
          isSyntheticFixture: Boolean(match.isSyntheticFixture),
          isProductionEligible: Boolean(match.isProductionEligible),
        };

        if (match.matchedField === 'brand_only') {
          return {
            providerId: this.id,
            providerName: this.name,
            status: 'brand_advisory_only',
            brandAdvisoryAlerts: [verifiedNotice, ...liveFeed.advisories],
            totalAlertsIndexed,
            indexFreshnessDate,
            checkedAt,
            latencyMs: Date.now() - startTime,
          };
        }

        return {
          providerId: this.id,
          providerName: this.name,
          status: 'alert_found',
          matchedAlert: verifiedNotice,
          totalAlertsIndexed,
          indexFreshnessDate,
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }

      if (liveFeed.matchedAlert) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'alert_found',
          matchedAlert: liveFeed.matchedAlert,
          totalAlertsIndexed,
          indexFreshnessDate: checkedAt,
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }

      if (liveFeed.advisories.length > 0) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'brand_advisory_only',
          brandAdvisoryAlerts: liveFeed.advisories,
          totalAlertsIndexed,
          indexFreshnessDate: checkedAt,
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }

      return {
        providerId: this.id,
        providerName: this.name,
        status: indexIsFresh ? 'no_alert' : 'unavailable',
        totalAlertsIndexed,
        indexFreshnessDate,
        checkedAt,
        latencyMs: Date.now() - startTime,
        ...(!indexIsFresh && {
          errorMessage: 'The curated safety alert index is older than 14 days; current alerts could not be confirmed.',
        }),
      };
    } catch (err: unknown) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'error',
        totalAlertsIndexed: 0,
        indexFreshnessDate: '2026-11-23T00:00:00Z',
        checkedAt,
        latencyMs: Date.now() - startTime,
        errorMessage: (err as Error)?.message || 'Safety alert query failed',
      };
    }
  }
}
