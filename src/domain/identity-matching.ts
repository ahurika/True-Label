
import { normalizeRegistrationNumber, normalizeText } from './normalization';

/**
 * ============================================================
 * TRUELABEL DOMAIN: IDENTITY MATCHING
 * Explicitly compares pack identity fields against official records:
 * - registrationNumber (exact after format-safe normalization)
 * - productName (with justified naming variation tolerance)
 * - brand (with lookalike spelling detection)
 * - manufacturer (physical manufacturing entity ONLY)
 * - applicant (Marketing Authorization Holder / applicant ONLY)
 *
 * Invariants:
 * 1. Missing optional fields return 'not_provided' — NEVER treated as a positive match
 *    and NEVER equated with a mismatch.
 * 2. A material product-name, brand, manufacturer, applicant, or registration-number
 *    conflict sets isMaterialMismatch = true.
 * 3. Applicant and manufacturer are never conflated against each other.
 * ============================================================
 */

export type FieldComparisonOutcome = 'matched' | 'mismatched' | 'not_provided';

export interface IdentityMatchOptions {
  packRegistrationNumber?: string;
  recordRegistrationNumber?: string;
  packApplicant?: string;
  recordApplicant?: string;
}

export interface IdentityMatchResult {
  registrationNumberOutcome: FieldComparisonOutcome;
  brandOutcome: FieldComparisonOutcome;
  productNameOutcome: FieldComparisonOutcome;
  manufacturerOutcome: FieldComparisonOutcome;
  applicantOutcome: FieldComparisonOutcome;
  registrationNumberMatches: boolean;
  brandMatches: boolean;
  productNameMatches: boolean;
  manufacturerMatches: boolean;
  applicantMatches: boolean;
  isLookalikeName: boolean;
  isMaterialMismatch: boolean;
  mismatchDetails: string[];
  overallIdentityMatch: boolean;
  confidenceScore: number;
}

const GENERIC_PACK_FILLER_TOKENS = new Set([
  'the',
  'and',
  'for',
  'with',
  'pack',
  'packet',
  'sachet',
  'bottle',
  'box',
  'carton',
  'tin',
]);

function singularizeToken(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1);
  }
  return token;
}

function normalizeUnitSpacing(text: string): string {
  return text.replace(/(\d)\s+(mg|ml|mcg|g|kg|iu|l)\b/gi, '$1$2');
}

function extractCoreProductTokens(raw: string, brandToStrip?: string): string[] {
  const norm = normalizeText(normalizeUnitSpacing(raw));
  if (!norm) return [];
  const brandTokens = new Set(
    normalizeText(brandToStrip || '')
      .split(' ')
      .filter((t) => t.length > 1)
      .map(singularizeToken)
  );

  return norm
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !GENERIC_PACK_FILLER_TOKENS.has(t))
    .map(singularizeToken)
    .filter((t) => !brandTokens.has(t));
}

/**
 * Calculates Levenshtein edit distance between two normalized strings.
 */
export function calculateLevenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = [];
  for (let i = 0; i <= m; i++) {
    d[i] = [];
    d[i]![0] = i;
  }
  for (let j = 0; j <= n; j++) {
    d[0]![j] = j;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const row = d[i]!;
      const prevRow = d[i - 1]!;
      row[j] = Math.min(
        (prevRow[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prevRow[j - 1] ?? 0) + cost
      );
    }
  }

  return d[m]?.[n] ?? 0;
}

/**
 * Calculates normalized string similarity ratio between 0 and 1.
 */
export function calculateTextSimilarity(a?: string, b?: string): number {
  const normA = normalizeText(normalizeUnitSpacing(a || ''));
  const normB = normalizeText(normalizeUnitSpacing(b || ''));
  if (!normA && !normB) return 1.0;
  if (!normA || !normB) return 0.0;
  if (normA === normB) return 1.0;

  if (normA.includes(normB) || normB.includes(normA)) {
    const minLen = Math.min(normA.length, normB.length);
    const maxLen = Math.max(normA.length, normB.length);
    return minLen / maxLen > 0.6 ? 0.85 : 0.7;
  }

  const distance = calculateLevenshteinDistance(normA, normB);
  const maxLength = Math.max(normA.length, normB.length);
  return Math.max(0, 1 - distance / maxLength);
}

function compareEntityNames(packEntity?: string, recordEntity?: string): boolean {
  const normPack = normalizeText(packEntity || '');
  const normRec = normalizeText(recordEntity || '');
  if (!normPack || !normRec) return false;
  if (normPack === normRec || normPack.includes(normRec) || normRec.includes(normPack)) {
    return true;
  }
  return calculateTextSimilarity(normPack, normRec) >= 0.6;
}

function evaluateProductNameComparison(
  packBrand: string | undefined,
  packProductName: string | undefined,
  recordBrand: string | undefined,
  recordProductName: string | undefined
): boolean {
  const normPackProd = normalizeText(normalizeUnitSpacing(packProductName || ''));
  const normRecProd = normalizeText(normalizeUnitSpacing(recordProductName || ''));
  if (!normPackProd || !normRecProd) return false;

  // 1. Direct normalized comparison or containment (when short name >= 4 chars)
  if (normPackProd === normRecProd) return true;
  if (
    (normPackProd.length >= 4 && normRecProd.includes(normPackProd)) ||
    (normRecProd.length >= 4 && normPackProd.includes(normRecProd))
  ) {
    return true;
  }
  if (calculateTextSimilarity(normPackProd, normRecProd) >= 0.65) {
    return true;
  }

  // 2. Combined [brand + productName] comparison for split vs. joined naming
  //    e.g. packBrand="Emzor", packProductName="Paracetamol" vs recordProductName="Emzor Paracetamol Tablets"
  //    or packBrand="", packProductName="Emzor Paracetamol Tablets 500mg" vs recordBrand="Emzor", recordProductName="Paracetamol Tablets 500mg"
  const combinedPack = normalizeText(
    normalizeUnitSpacing([packBrand, packProductName].filter(Boolean).join(' '))
  );
  const combinedRec = normalizeText(
    normalizeUnitSpacing([recordBrand, recordProductName].filter(Boolean).join(' '))
  );
  if (combinedPack && combinedRec) {
    if (
      combinedPack === combinedRec ||
      (combinedPack.length >= 5 && combinedRec.includes(combinedPack)) ||
      (combinedRec.length >= 5 && combinedPack.includes(combinedRec)) ||
      calculateTextSimilarity(combinedPack, combinedRec) >= 0.65
    ) {
      return true;
    }
  }

  // 3. Token-order & pluralization invariance on core product nouns
  //    e.g. "Paracetamol 500 mg Tablets" vs "Paracetamol Tablets 500mg",
  //    or "Digestive the original" (McVities) vs "McVitie's Digestives the original wheat biscuits"
  const packTokens = extractCoreProductTokens(
    packProductName || '',
    recordBrand || packBrand
  );
  const recTokens = extractCoreProductTokens(
    recordProductName || '',
    recordBrand || packBrand
  );

  if (packTokens.length > 0 && recTokens.length > 0) {
    // Distinguish clinical dose tokens (mg, mcg, iu) from net pack weight/volume tokens (1kg, 70g, 50cl)
    // and from product noun tokens so two unrelated 500mg drugs never match on dose alone,
    // while "Semovita (Fortified Wheat Flour)" legitimately matches "Semovita 1kg Pack".
    const isClinicalDose = (t: string) => /^\d+(?:\.\d+)?(?:mg|mcg|iu)\b/i.test(t);
    const isPackNetMeasure = (t: string) => /^\d+(?:\.\d+)?(?:kg|g|cl|l|ml|oz)s?$/i.test(t);
    const isNumericOnly = (t: string) => /^\d+(?:[./]\d+)*$/.test(t);

    const packClinicalDoses = packTokens.filter((t) => isClinicalDose(t) || isNumericOnly(t));
    const recClinicalDoses = recTokens.filter((t) => isClinicalDose(t) || isNumericOnly(t));
    const hasDoseConflict =
      packClinicalDoses.length > 0 &&
      recClinicalDoses.length > 0 &&
      !packClinicalDoses.some((d) => recClinicalDoses.includes(d));

    if (!hasDoseConflict) {
      const packNounTokens = packTokens.filter(
        (t) => !isClinicalDose(t) && !isPackNetMeasure(t) && !isNumericOnly(t)
      );
      const recNounTokens = recTokens.filter(
        (t) => !isClinicalDose(t) && !isPackNetMeasure(t) && !isNumericOnly(t)
      );

      if (packNounTokens.length > 0 && recNounTokens.length > 0) {
        const recNounSet = new Set(recNounTokens);
        const matchedNouns = packNounTokens.filter((t) => recNounSet.has(t)).length;
        const minNounLen = Math.min(packNounTokens.length, recNounTokens.length);

        const GENERIC_DOSAGE_WORDS = new Set([
          'tablet',
          'capsule',
          'syrup',
          'suspension',
          'softgel',
          'injection',
          'cream',
          'ointment',
          'drop',
          'powder',
          'solution',
        ]);
        const matchedSpecificNouns = packNounTokens.filter(
          (t) => recNounSet.has(t) && !GENERIC_DOSAGE_WORDS.has(t)
        );

        if (matchedSpecificNouns.length >= 1 && matchedNouns / minNounLen >= 0.6) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Matches confirmed pack details with a registry record using explicit field outcomes.
 */
export function matchIdentity(
  packBrand: string | undefined,
  packProductName: string | undefined,
  packManufacturer: string | undefined,
  recordBrand: string | undefined,
  recordProductName: string | undefined,
  recordManufacturer: string | undefined,
  options?: IdentityMatchOptions
): IdentityMatchResult {
  const mismatchDetails: string[] = [];
  let isLookalike = false;

  // 0. Registration Number comparison (when both are supplied)
  const normPackReg = normalizeRegistrationNumber(options?.packRegistrationNumber || '');
  const normRecReg = normalizeRegistrationNumber(options?.recordRegistrationNumber || '');
  let registrationNumberOutcome: FieldComparisonOutcome = 'not_provided';
  if (normPackReg && normRecReg) {
    if (normPackReg === normRecReg) {
      registrationNumberOutcome = 'matched';
    } else {
      registrationNumberOutcome = 'mismatched';
      mismatchDetails.push(
        `Registration number on pack ("${options?.packRegistrationNumber}") differs from official record ("${options?.recordRegistrationNumber}")`
      );
    }
  }

  const normPackBrand = normalizeText(packBrand || '');
  const normRecBrand = normalizeText(recordBrand || '');
  const normPackProd = normalizeText(packProductName || '');
  const normRecProd = normalizeText(recordProductName || '');
  const normPackMfg = normalizeText(packManufacturer || '');
  const normRecMfg = normalizeText(recordManufacturer || '');
  const normPackApp = normalizeText(options?.packApplicant || '');
  const normRecApp = normalizeText(options?.recordApplicant || '');

  // 1. Brand comparison (missing brand is 'not_provided', NEVER auto-true and NEVER a mismatch)
  let brandOutcome: FieldComparisonOutcome = 'not_provided';
  if (normPackBrand && normRecBrand) {
    const brandSim = calculateTextSimilarity(normPackBrand, normRecBrand);
    const singularPackBrand = singularizeToken(normPackBrand);
    const singularRecBrand = singularizeToken(normRecBrand);
    if (brandSim >= 0.88 || singularPackBrand === singularRecBrand) {
      brandOutcome = 'matched';
    } else if (brandSim >= 0.55) {
      isLookalike = true;
      brandOutcome = 'mismatched';
      mismatchDetails.push(
        `Brand on pack ("${packBrand}") resembles registered brand ("${recordBrand}") but does not match`
      );
    } else {
      brandOutcome = 'mismatched';
      mismatchDetails.push(
        `Brand on pack ("${packBrand}") does not match record brand ("${recordBrand}")`
      );
    }
  } else if (normPackBrand && !normRecBrand) {
    // Official source has no separate brand column (e.g. Greenbook/NAPAMS):
    // Check whether brand appears in official productName, manufacturer, or applicant
    const singularPackBrand = singularizeToken(normPackBrand);
    const recProdSingular = normRecProd.split(' ').map(singularizeToken).join(' ');
    if (
      normRecProd.includes(normPackBrand) ||
      recProdSingular.includes(singularPackBrand) ||
      (normRecMfg && normRecMfg.includes(normPackBrand)) ||
      (normRecApp && normRecApp.includes(normPackBrand))
    ) {
      brandOutcome = 'matched';
    } else if (normRecProd) {
      // Check if first token of official product name is a lookalike of packBrand
      const firstRecToken = normRecProd.split(' ')[0] || '';
      const firstTokenSim = firstRecToken ? calculateTextSimilarity(normPackBrand, firstRecToken) : 0;
      if (firstTokenSim >= 0.55 && firstTokenSim < 0.88) {
        isLookalike = true;
      }
      brandOutcome = 'mismatched';
      mismatchDetails.push(
        `Brand on pack ("${packBrand}") does not appear in official record ("${recordProductName}")`
      );
    }
  } else if (!normPackBrand && normRecBrand && normPackProd) {
    // Pack omitted separate brand field, but check if packProductName explicitly includes recordBrand
    const singularRecBrand = singularizeToken(normRecBrand);
    const packProdSingular = normPackProd.split(' ').map(singularizeToken).join(' ');
    if (normPackProd.includes(normRecBrand) || packProdSingular.includes(singularRecBrand)) {
      brandOutcome = 'matched';
    } else {
      brandOutcome = 'not_provided';
    }
  }

  // 2. Product name comparison (explicitly evaluated; mismatch ALWAYS triggers material mismatch)
  let productNameOutcome: FieldComparisonOutcome = 'not_provided';
  if (normPackProd && normRecProd) {
    if (evaluateProductNameComparison(packBrand, packProductName, recordBrand, recordProductName)) {
      productNameOutcome = 'matched';
    } else {
      const prodSim = calculateTextSimilarity(normPackProd, normRecProd);
      if (prodSim >= 0.5 && prodSim < 0.65) {
        isLookalike = true;
      }
      productNameOutcome = 'mismatched';
      mismatchDetails.push(
        `Product name on pack ("${packProductName}") differs from registered product ("${recordProductName}")`
      );
    }
  }

  // 3. Physical Manufacturer comparison (ONLY when BOTH pack and record provide physical manufacturer)
  let manufacturerOutcome: FieldComparisonOutcome = 'not_provided';
  if (normPackMfg && normRecMfg) {
    if (compareEntityNames(packManufacturer, recordManufacturer)) {
      manufacturerOutcome = 'matched';
    } else {
      manufacturerOutcome = 'mismatched';
      mismatchDetails.push(
        `Manufacturer on pack ("${packManufacturer}") differs from registered manufacturer ("${recordManufacturer}")`
      );
    }
  }

  // 4. Applicant / Marketing Authorization Holder comparison (ONLY when BOTH provide applicant)
  let applicantOutcome: FieldComparisonOutcome = 'not_provided';
  if (normPackApp && normRecApp) {
    if (compareEntityNames(options?.packApplicant, options?.recordApplicant)) {
      applicantOutcome = 'matched';
    } else {
      applicantOutcome = 'mismatched';
      mismatchDetails.push(
        `Applicant/holder on pack ("${options?.packApplicant}") differs from registered applicant ("${options?.recordApplicant}")`
      );
    }
  }

  const registrationNumberMatches = registrationNumberOutcome === 'matched';
  const brandMatches = brandOutcome === 'matched';
  const productNameMatches = productNameOutcome === 'matched';
  const manufacturerMatches = manufacturerOutcome === 'matched';
  const applicantMatches = applicantOutcome === 'matched';

  // ANY conflicting field is a material mismatch (product-name mismatch can never bypass!)
  const isMaterialMismatch =
    registrationNumberOutcome === 'mismatched' ||
    productNameOutcome === 'mismatched' ||
    brandOutcome === 'mismatched' ||
    manufacturerOutcome === 'mismatched' ||
    applicantOutcome === 'mismatched';

  // Positive overall identity match requires NO conflicts AND positive product-name confirmation
  const overallIdentityMatch = !isMaterialMismatch && productNameOutcome === 'matched';

  const matchedCount = [
    brandMatches,
    productNameMatches,
    manufacturerMatches,
    applicantMatches,
  ].filter(Boolean).length;

  const confidenceScore = isMaterialMismatch
    ? isLookalike
      ? 0.45
      : 0.2
    : overallIdentityMatch
      ? Math.min(0.98, 0.78 + matchedCount * 0.06)
      : 0.4;

  return {
    registrationNumberOutcome,
    brandOutcome,
    productNameOutcome,
    manufacturerOutcome,
    applicantOutcome,
    registrationNumberMatches,
    brandMatches,
    productNameMatches,
    manufacturerMatches,
    applicantMatches,
    isLookalikeName: isLookalike,
    isMaterialMismatch,
    mismatchDetails,
    overallIdentityMatch,
    confidenceScore,
  };
}
