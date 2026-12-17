/**
 * Pure deterministic, unit-aware medicine strength parser and comparator.
 *
 * Prevents dangerous false equivalences:
 * - Never equates different units (e.g., 500mcg vs 500mg).
 * - Never equates substring numbers (e.g., 1500mg vs 500mg).
 * - Never equates combination strengths with single-component strengths (e.g., 20mg/120mg vs 20mg).
 * - Fails closed to 'inconclusive' when either strength string cannot be parsed reliably.
 */

export interface ParsedStrengthComponent {
  value: number;
  unit: string;
}

export type StrengthComparisonOutcome =
  | 'matched'
  | 'mismatched'
  | 'inconclusive'
  | 'not_provided';

export interface StrengthComparisonResult {
  outcome: StrengthComparisonOutcome;
  packComponents?: ParsedStrengthComponent[];
  officialComponents?: ParsedStrengthComponent[];
}

const VOLUME_UNITS = new Set(['ml', 'l']);

function canonicalizeUnit(rawUnit: string): string | null {
  const cleaned = rawUnit
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, '')
    .trim();

  switch (cleaned) {
    case 'mg':
    case 'mgs':
    case 'milligram':
    case 'milligrams':
      return 'mg';
    case 'mcg':
    case 'ug':
    case 'µg':
    case 'μg':
    case 'microgram':
    case 'micrograms':
      return 'mcg';
    case 'g':
    case 'gm':
    case 'gms':
    case 'gram':
    case 'grams':
      return 'g';
    case 'kg':
    case 'kilogram':
    case 'kilograms':
      return 'kg';
    case 'ng':
    case 'nanogram':
    case 'nanograms':
      return 'ng';
    case 'iu':
    case 'internationalunit':
    case 'internationalunits':
      return 'iu';
    case '%':
    case '%w/v':
    case '%w/w':
    case '%v/v':
    case 'percent':
      return '%';
    case 'ml':
    case 'mls':
    case 'millilitre':
    case 'millilitres':
    case 'milliliter':
    case 'milliliters':
      return 'ml';
    case 'l':
    case 'litre':
    case 'litres':
    case 'liter':
    case 'liters':
      return 'l';
    case 'mmol':
    case 'mmols':
      return 'mmol';
    case 'meq':
      return 'meq';
    default:
      return null;
  }
}

/**
 * Parses a medicine strength string into structured `(value, canonicalUnit)` components.
 * Returns `null` if any segment lacks a valid positive number or recognized clinical unit.
 */
export function parseMedicineStrength(raw?: string | null): ParsedStrengthComponent[] | null {
  if (!raw || !raw.trim()) return null;

  // Normalize harmless formatting while preserving units and numeric boundaries
  const preCleaned = raw
    .trim()
    .toLowerCase()
    // Remove thousands-grouping commas inside numbers (e.g., "1,000 mg" -> "1000 mg")
    // without touching commas that follow a unit ("20 mg, 120 mg")
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
    // Strip harmless percentage basis qualifiers after % (e.g., "1% w/v" -> "1%")
    .replace(/%\s*(?:w\/v|w\/w|v\/v)\b/g, '%')
    // Normalize "per" into "/" for concentration ratios (e.g., "125 mg per 5 ml" -> "125 mg / 5 ml")
    .replace(/\bper\b/g, '/');

  // Split top-level combination separators: ",", "+", ";", "&", " and "
  const primarySegments = preCleaned
    .split(/(?:[,+;&]|\band\b)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (primarySegments.length === 0) return null;

  const components: ParsedStrengthComponent[] = [];

  for (const segment of primarySegments) {
    // Case A: Shared trailing unit across slash-separated numbers (e.g., "20/120 mg" or "80/480mg")
    const sharedUnitMatch = segment.match(
      /^(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)+)\s*([a-zµμ.%]+)$/i
    );
    if (sharedUnitMatch) {
      const numsRaw = sharedUnitMatch[1]!;
      const unitRaw = sharedUnitMatch[2]!;
      const unit = canonicalizeUnit(unitRaw);
      if (!unit || VOLUME_UNITS.has(unit)) {
        return null;
      }
      const nums = numsRaw.split('/').map((n) => Number(n.trim()));
      if (nums.some((n) => !Number.isFinite(n) || n <= 0)) {
        return null;
      }
      for (const value of nums) {
        components.push({ value, unit });
      }
      continue;
    }

    // Case B: Contains "/" -> either a concentration ratio (e.g. "125mg/5ml", "100mg/ml")
    // or slash-separated active components each carrying their own unit (e.g. "20mg/120mg")
    if (segment.includes('/')) {
      const slashParts = segment.split('/').map((p) => p.trim());
      if (slashParts.some((p) => p.length === 0)) {
        return null;
      }

      // Check 2-part concentration ratio: <num><doseUnit> / [optionalNum]<volumeUnit>
      if (slashParts.length === 2) {
        const numMatch = slashParts[0]!.match(/^(\d+(?:\.\d+)?)\s*([a-zµμ.%]+)$/i);
        const denMatch = slashParts[1]!.match(/^(\d+(?:\.\d+)?)?\s*([a-zµμ.%]+)$/i);
        if (numMatch && denMatch) {
          const numVal = Number(numMatch[1]);
          const numUnit = canonicalizeUnit(numMatch[2]!);
          const denVal = denMatch[1] ? Number(denMatch[1]) : 1;
          const denUnit = canonicalizeUnit(denMatch[2]!);

          if (
            Number.isFinite(numVal) &&
            numVal > 0 &&
            numUnit &&
            Number.isFinite(denVal) &&
            denVal > 0 &&
            denUnit &&
            VOLUME_UNITS.has(denUnit)
          ) {
            const denomPrefix = denVal === 1 ? '' : String(denVal);
            components.push({
              value: numVal,
              unit: `${numUnit}/${denomPrefix}${denUnit}`,
            });
            continue;
          }
        }
      }

      // Otherwise every slash-separated part must be an explicit <num><non-volume doseUnit> component
      const subComponents: ParsedStrengthComponent[] = [];
      for (const part of slashParts) {
        const partMatch = part.match(/^(\d+(?:\.\d+)?)\s*([a-zµμ.%]+)$/i);
        if (!partMatch) return null;
        const val = Number(partMatch[1]);
        const unit = canonicalizeUnit(partMatch[2]!);
        if (!Number.isFinite(val) || val <= 0 || !unit) {
          return null;
        }
        subComponents.push({ value: val, unit });
      }
      components.push(...subComponents);
      continue;
    }

    // Case C: Standard single component (<number> <unit>, e.g., "500mg", "500 mcg", "0.5 %")
    const singleMatch = segment.match(/^(\d+(?:\.\d+)?)\s*([a-zµμ.%]+)$/i);
    if (!singleMatch) {
      return null;
    }
    const value = Number(singleMatch[1]);
    const unit = canonicalizeUnit(singleMatch[2]!);
    if (!Number.isFinite(value) || value <= 0 || !unit) {
      return null;
    }
    components.push({ value, unit });
  }

  return components.length > 0 ? components : null;
}

/**
 * Compares pack medicine strength against official record medicine strength.
 * - Returns 'not_provided' if either side is empty.
 * - Returns 'inconclusive' if either side cannot be reliably parsed into numeric+unit pairs.
 * - Returns 'matched' only when both sides have the exact same component count, numeric values, and canonical units.
 * - Returns 'mismatched' when both sides parse cleanly and differ in count, value, or unit.
 */
export function compareMedicineStrengths(
  packStrength?: string | null,
  officialStrength?: string | null
): StrengthComparisonResult {
  if (!packStrength?.trim() || !officialStrength?.trim()) {
    return { outcome: 'not_provided' };
  }

  const packComponents = parseMedicineStrength(packStrength);
  const officialComponents = parseMedicineStrength(officialStrength);

  if (!packComponents || !officialComponents) {
    return {
      outcome: 'inconclusive',
      packComponents: packComponents ?? undefined,
      officialComponents: officialComponents ?? undefined,
    };
  }

  if (packComponents.length !== officialComponents.length) {
    return {
      outcome: 'mismatched',
      packComponents,
      officialComponents,
    };
  }

  // Compare multiset of (value, unit) so "20mg/120mg" and "120 mg + 20 mg" or "20 mg, 120 mg" match cleanly
  // while never matching unequal values, units, or cardinalities.
  const sortKey = (c: ParsedStrengthComponent) => `${c.unit}:${c.value}`;
  const sortedPack = [...packComponents].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const sortedOfficial = [...officialComponents].sort((a, b) =>
    sortKey(a).localeCompare(sortKey(b))
  );

  for (let i = 0; i < sortedPack.length; i++) {
    const p = sortedPack[i]!;
    const o = sortedOfficial[i]!;
    if (p.unit !== o.unit || Math.abs(p.value - o.value) > 1e-9) {
      return {
        outcome: 'mismatched',
        packComponents,
        officialComponents,
      };
    }
  }

  return {
    outcome: 'matched',
    packComponents,
    officialComponents,
  };
}
