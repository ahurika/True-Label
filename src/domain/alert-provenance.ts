import { EvidenceClassification } from './types';

/**
 * ============================================================================
 * TRUELABEL DOMAIN: STATUTORY ALERT PROVENANCE VALIDATOR
 * ============================================================================
 *
 * ARCHITECTURAL BOUNDARY & LIMITATION STATEMENT:
 * TrueLabel evaluates documentary provenance, exact domain authorization, path
 * specificity, and accountable reviewer sign-off records.
 *
 * It does NOT perform live automated web crawling, TLS content attestation, or
 * cryptographic document hashing of NAFDAC portal HTML over the wire at runtime.
 *
 * Therefore:
 * 1. An HTTPS URL alone is NEVER proof of authenticity.
 * 2. An alert cannot be granted production eligibility merely by setting boolean
 *    flags or plausible timestamps.
 * 3. Production eligibility strictly requires an accountable, documented reviewer
 *    sign-off record (`verifiedBy` and `verifiedAt`) linked to specific affected
 *    batch or pack evidence.
 * ============================================================================
 */

/**
 * Placeholder, generic, and fabricated reviewer identifiers that cannot establish accountability.
 */
export const DISALLOWED_ALERT_REVIEWERS = new Set([
  'unassigned',
  'auto',
  'unknown',
  'placeholder',
  'test',
  'mock',
  'lead-auditor-regulatory-signoff',
  'none',
  'admin',
  'anonymous',
  'default',
]);

/**
 * Exact allowlist of approved statutory NAFDAC domains (shared with registry-provenance.ts).
 * Arbitrary subdomains (e.g. attacker.nafdac.gov.ng or untrusted endpoints) are strictly rejected.
 */
export const EXACT_APPROVED_NAFDAC_DOMAINS = new Set([
  'nafdac.gov.ng',
  'www.nafdac.gov.ng',
  'greenbook.nafdac.gov.ng',
  'registration.nafdac.gov.ng',
  'services.nafdac.gov.ng',
]);

/**
 * Primary official NAFDAC publication hosts permitted for recall and safety alert notices.
 * Application portals/subdomains (such as greenbook.* or registration.*) are NOT valid alert notice hosts.
 */
export const PRIMARY_APPROVED_NAFDAC_ALERT_DOMAINS = new Set([
  'nafdac.gov.ng',
  'www.nafdac.gov.ng',
]);

/**
 * Generic portal roots, directory indices, and category listing paths that do NOT identify a specific notice.
 */
const GENERIC_PORTAL_PATHS = new Set([
  '',
  '/',
  '/category',
  '/category/',
  '/category/public-alerts',
  '/category/public-alerts/',
  '/category/recalls-and-alerts',
  '/category/recalls-and-alerts/',
  '/public-alerts',
  '/public-alerts/',
  '/recalls-and-alerts',
  '/recalls-and-alerts/',
  '/alerts',
  '/alerts/',
  '/safety-alerts',
  '/safety-alerts/',
  '/news',
  '/news/',
  '/press-releases',
  '/press-releases/',
  '/our-services',
  '/about-nafdac',
  '/contact-us',
  '/feed',
  '/wp-json',
  '/wp-admin',
  '/wp-login.php',
]);

/**
 * Recognized single-level official notice directories on nafdac.gov.ng (/<directory>/<notice-slug>).
 * Category/archive prefixes (/category/...) are deliberately excluded.
 */
const APPROVED_NOTICE_DIRECTORIES = new Set([
  'safety-alerts',
  'public-alerts',
  'recalls-and-alerts',
  'alerts',
]);

const DISALLOWED_GENERIC_LEAVES = new Set([
  'index',
  'home',
  'default',
  'alerts',
  'all',
  'public-alerts',
  'recalls-and-alerts',
  'safety-alerts',
]);

// Prefixed notice directory slugs (/<approved-dir>/<slug>): hyphenated multi-token lowercase alphanumeric slug, zero dots/extensions
const PREFIXED_NOTICE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
// Root or /YYYY/MM/ WordPress notice slugs: stricter >=3-token hyphenated slug paired with regulatory notice keywords
const ROOT_WORDPRESS_NOTICE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+){2,}$/;
const REGULATORY_NOTICE_KEYWORD_RE =
  /(?:^|-)(?:public-alert|safety-alert|recall|recalls|alert|alerts|warning|falsified|substandard|counterfeit|contaminated|unregistered|withdrawal|withdrawn|prohibited|banned)(?:-|$)/;
// Rejects backslashes, double slashes, dot-dot traversal, and ANY percent-encoded path character (including %25 double-encoding)
const MALICIOUS_OR_ENCODED_PATH_RE = /(?:%|\\|\/\/|\.\.)/;

function validateSingleAlertNoticeUrl(urlStr: string, label: string): string[] {
  const urlReasons: string[] = [];
  const rawUrlTrimmed = urlStr.trim();

  if (!rawUrlTrimmed) {
    urlReasons.push(`${label} cannot be blank`);
    return urlReasons;
  }

  if (rawUrlTrimmed.includes('\\')) {
    urlReasons.push(`${label} contains disallowed backslash characters`);
  }

  try {
    const parsed = new URL(rawUrlTrimmed);

    // Protocol check: Strict HTTPS required
    if (parsed.protocol !== 'https:') {
      urlReasons.push(
        `${label} must use secure HTTPS; received protocol '${parsed.protocol}'`
      );
    }

    // Rejection of deceptive URL elements: userinfo, non-default ports, trailing dot hostnames
    if (parsed.username || parsed.password) {
      urlReasons.push(`${label} contains unexpected user credentials or userinfo`);
    }

    if (parsed.port && parsed.port !== '443') {
      urlReasons.push(
        `${label} must use default HTTPS port 443; received port '${parsed.port}'`
      );
    }

    if (parsed.hostname.endsWith('.')) {
      urlReasons.push(`Deceptive trailing dot detected in ${label} hostname`);
    }

    // Hostname check: Primary official NAFDAC alert hosts only (nafdac.gov.ng, www.nafdac.gov.ng)
    const cleanHost = parsed.hostname.toLowerCase();
    if (!PRIMARY_APPROVED_NAFDAC_ALERT_DOMAINS.has(cleanHost)) {
      urlReasons.push(
        `Source domain '${cleanHost}' is not in the exact approved statutory NAFDAC domain allowlist for alert notices: [${Array.from(
          PRIMARY_APPROVED_NAFDAC_ALERT_DOMAINS
        ).join(', ')}]`
      );
    }

    // Specific Published Notice Path Validation (inspects both raw pre-normalized path and parsed pathname)
    const rawWithoutScheme = rawUrlTrimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    const rawAuthority = rawWithoutScheme.split(/[/?#]/)[0] || '';
    const rawPathPart = rawWithoutScheme.slice(rawAuthority.length).split(/[?#]/)[0] || '';

    if (
      MALICIOUS_OR_ENCODED_PATH_RE.test(rawPathPart) ||
      MALICIOUS_OR_ENCODED_PATH_RE.test(parsed.pathname)
    ) {
      urlReasons.push(
        `${label} contains disallowed path traversal, percent-encoded characters, or malformed path pattern`
      );
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    if (
      GENERIC_PORTAL_PATHS.has(cleanPath) ||
      cleanPath === '' ||
      cleanPath.startsWith('/category/') ||
      cleanPath.startsWith('/tag/') ||
      cleanPath.startsWith('/author/') ||
      cleanPath.startsWith('/page/') ||
      cleanPath.startsWith('/wp-admin/') ||
      cleanPath.startsWith('/wp-json/') ||
      cleanPath.startsWith('/wp-content/') ||
      cleanPath.startsWith('/wp-includes/')
    ) {
      urlReasons.push(
        `${label} points to a general portal homepage, archive, or category listing, not a specific official notice page`
      );
    } else {
      const segments = cleanPath.split('/').filter(Boolean);
      const leaf = segments[segments.length - 1] || '';

      if (leaf.length < 10 || DISALLOWED_GENERIC_LEAVES.has(leaf) || !PREFIXED_NOTICE_SLUG_RE.test(leaf)) {
        urlReasons.push(
          `${label} leaf slug '${leaf}' does not identify a valid specific published notice document`
        );
      }

      // 1) Approved prefixed notice path: strictly /<approved-directory>/<valid-notice-slug> (no arbitrary nested subpaths)
      const isValidPrefixedNotice =
        segments.length === 2 &&
        APPROVED_NOTICE_DIRECTORIES.has(segments[0] || '') &&
        leaf.length >= 10 &&
        PREFIXED_NOTICE_SLUG_RE.test(leaf) &&
        !DISALLOWED_GENERIC_LEAVES.has(leaf);

      // 2) Legitimate WordPress notice published at root (/<notice-slug>/) or date path (/YYYY/MM/<notice-slug>/)
      const isRootOrDateWordPressPost =
        segments.length === 1 ||
        (segments.length === 3 &&
          /^20\d{2}$/.test(segments[0] || '') &&
          /^(?:0[1-9]|1[0-2])$/.test(segments[1] || ''));
      const isValidRootWordPressNotice =
        isRootOrDateWordPressPost &&
        leaf.length >= 12 &&
        ROOT_WORDPRESS_NOTICE_SLUG_RE.test(leaf) &&
        REGULATORY_NOTICE_KEYWORD_RE.test(leaf) &&
        !DISALLOWED_GENERIC_LEAVES.has(leaf);

      if (!isValidPrefixedNotice && !isValidRootWordPressNotice) {
        urlReasons.push(
          `${label} path '${parsed.pathname}' does not reside under an approved statutory public notice directory or verified recall notice slug`
        );
      }
    }
  } catch {
    urlReasons.push(`${label} '${urlStr}' is malformed and cannot be parsed as a valid URL`);
  }

  return urlReasons;
}

export interface AlertProvenanceInput {
  alertNumber?: string;
  title?: string;
  sourceUrl?: string;
  officialSourceUrl?: string;
  retrievedAt?: Date | string | null;
  lastCheckedAt?: Date | string | null;
  lastReviewDate?: Date | string | null;
  verifiedAt?: Date | string | null;
  verifiedBy?: string | null;
  evidenceClassification?: EvidenceClassification | string | null;
  isSyntheticFixture?: boolean | null;
  isProductionEligible?: boolean | null;
  affectedPackNames?: string[];
  batchNumbers?: string[];
  matchedField?: 'batch_number' | 'affected_pack_name' | 'brand_only' | string;
  matchedValue?: string;
}

export interface AlertProvenanceValidationResult {
  isValid: boolean;
  reasons: string[];
}

/**
 * Validates whether an alert meets all strict production evidence-provenance requirements.
 * Reusable across database alert lookups, curated alert fallbacks, and verdict engine gates.
 */
export function validateAlertProvenance(input: AlertProvenanceInput): AlertProvenanceValidationResult {
  const reasons: string[] = [];

  // 1. Evidence Classification Gate
  if (input.evidenceClassification !== 'independently_verified_official') {
    reasons.push(
      `Evidence classification must be 'independently_verified_official'; received '${input.evidenceClassification || 'none'}'`
    );
  }

  // 2. Production Eligibility Gate
  if (input.isProductionEligible !== true) {
    reasons.push('Alert has not been verified and approved as production eligible (isProductionEligible !== true)');
  }

  // 3. Synthetic Test Fixture Gate
  if (input.isSyntheticFixture === true) {
    reasons.push('Alert is marked as a synthetic test fixture and is barred from production matching');
  }

  // 4. Source URL & Domain Authorization Gate
  // Validate BOTH officialSourceUrl and sourceUrl whenever supplied; a valid officialSourceUrl
  // must NEVER excuse an untrusted or malformed secondary sourceUrl.
  const hasOfficialUrl = typeof input.officialSourceUrl === 'string' && input.officialSourceUrl.length > 0;
  const hasSecondaryUrl = typeof input.sourceUrl === 'string' && input.sourceUrl.length > 0;

  if (!hasOfficialUrl && !hasSecondaryUrl) {
    reasons.push('Alert is missing an official source URL');
  } else {
    if (hasOfficialUrl) {
      reasons.push(...validateSingleAlertNoticeUrl(input.officialSourceUrl!, 'Official source URL'));
    }
    if (
      hasSecondaryUrl &&
      (!hasOfficialUrl || input.sourceUrl!.trim() !== input.officialSourceUrl!.trim())
    ) {
      reasons.push(...validateSingleAlertNoticeUrl(input.sourceUrl!, 'Secondary source URL'));
    }
  }

  // 6. Evidence Identifying Exact Affected Product / Batch
  const hasBatches =
    Array.isArray(input.batchNumbers) &&
    input.batchNumbers.some((b) => Boolean(b && typeof b === 'string' && b.trim()));
  const hasPacks =
    Array.isArray(input.affectedPackNames) &&
    input.affectedPackNames.some((p) => Boolean(p && typeof p === 'string' && p.trim()));

  if (input.matchedField) {
    if (!input.matchedValue || !input.matchedValue.trim()) {
      reasons.push('Matched alert evidence is missing an affected product or batch identifier');
    }
  } else {
    if (!hasBatches && !hasPacks) {
      reasons.push('Alert record contains neither confirmed affected batch numbers nor affected pack names');
    }
  }

  // 7. Retrieval Timestamp
  if (!input.retrievedAt) {
    reasons.push('Alert record is missing a retrieval timestamp (retrievedAt)');
  } else {
    const d = new Date(input.retrievedAt);
    if (isNaN(d.getTime())) {
      reasons.push(`Invalid retrieval timestamp: '${input.retrievedAt}'`);
    }
  }

  // 8. Independent Verification & Accountable Reviewer Sign-Off Gate
  const reviewDate = input.verifiedAt || input.lastReviewDate || input.lastCheckedAt;
  if (!reviewDate) {
    reasons.push('Alert record is missing an independent verification/review timestamp (verifiedAt/lastReviewDate)');
  } else {
    const d = new Date(reviewDate);
    if (isNaN(d.getTime())) {
      reasons.push(`Invalid verification timestamp: '${reviewDate}'`);
    }
  }

  // Accountable Reviewer Requirement
  const reviewer = input.verifiedBy;
  if (
    !reviewer ||
    typeof reviewer !== 'string' ||
    !reviewer.trim() ||
    DISALLOWED_ALERT_REVIEWERS.has(reviewer.trim().toLowerCase())
  ) {
    reasons.push(
      'Alert lacks an accountable reviewer reference (verifiedBy); production eligibility cannot be granted without documented human audit'
    );
  }

  return {
    isValid: reasons.length === 0,
    reasons,
  };
}
