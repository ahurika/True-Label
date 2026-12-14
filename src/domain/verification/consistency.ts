import { normalizeRegistrationNumber, normalizeText } from '../normalization';
import { evaluateDateStatus } from '../date-validation';
import { matchIdentity, calculateTextSimilarity } from '../identity-matching';
import { VerifiedProductRecord } from '../providers/types';
import {
  BatchAndExpiryObservation,
  ExtractedVerificationAttributes,
  PackagingConsistencyItem,
} from './types';

function normalizeStrengthToken(raw?: string): string {
  if (!raw) return '';
  return raw.toLowerCase().replace(/\s+/g, '').trim();
}

/**
 * Compares extracted packaging attributes against an authoritative official registry record.
 * Evaluates registration number, product name, brand, manufacturer/applicant,
 * active ingredients, dosage form, and strength independently.
 */
export function evaluatePackagingConsistency(
  extracted: ExtractedVerificationAttributes,
  official: VerifiedProductRecord,
  additionalOfficialRecords: VerifiedProductRecord[] = []
): {
  checks: PackagingConsistencyItem[];
  hasCriticalMismatch: boolean;
  mismatchDetails: string[];
} {
  const checks: PackagingConsistencyItem[] = [];
  const mismatchDetails: string[] = [];

  // 1. Registration Number Check
  const normPackNo = normalizeRegistrationNumber(extracted.registrationNumber || '');
  const normOfficialNo = normalizeRegistrationNumber(official.registrationNumber);

  if (!normPackNo) {
    checks.push({
      field: 'registration_number',
      label: 'NAFDAC Registration Number',
      extractedValue: undefined,
      officialValue: official.registrationNumber,
      status: 'missing',
      severity: 'warning',
      detail: 'No NAFDAC registration number was provided from the packaging for exact number comparison.',
    });
  } else if (normPackNo === normOfficialNo) {
    checks.push({
      field: 'registration_number',
      label: 'NAFDAC Registration Number',
      extractedValue: extracted.registrationNumber,
      officialValue: official.registrationNumber,
      status: 'match',
      severity: 'info',
      detail: `Printed number matches official record (${official.registrationNumber}).`,
    });
  } else {
    const detail = `Printed registration number "${extracted.registrationNumber}" does not match official record "${official.registrationNumber}".`;
    checks.push({
      field: 'registration_number',
      label: 'NAFDAC Registration Number',
      extractedValue: extracted.registrationNumber,
      officialValue: official.registrationNumber,
      status: 'mismatch',
      severity: 'critical',
      detail,
    });
    mismatchDetails.push(detail);
  }

  // 2. Brand / Product Name / Manufacturer or Applicant Identity Check
  const officialMaker = official.manufacturer || official.applicant;
  const packMaker = extracted.manufacturer || extracted.applicant;
  const identity = matchIdentity(
    extracted.brand,
    extracted.productName,
    packMaker,
    official.brand || official.productName,
    official.productName,
    officialMaker
  );

  // Product name check
  if (!extracted.productName?.trim()) {
    checks.push({
      field: 'product_name',
      label: 'Product Name',
      officialValue: official.productName,
      status: 'missing',
      severity: 'info',
      detail: 'Product name was not supplied on scan/input.',
    });
  } else if (identity.productNameMatches) {
    checks.push({
      field: 'product_name',
      label: 'Product Name',
      extractedValue: extracted.productName,
      officialValue: official.productName,
      status: 'match',
      severity: 'info',
      detail: `Product name corresponds to "${official.productName}".`,
    });
  } else {
    const detail = `Product name on pack ("${extracted.productName}") differs from official record ("${official.productName}").`;
    checks.push({
      field: 'product_name',
      label: 'Product Name',
      extractedValue: extracted.productName,
      officialValue: official.productName,
      status: 'mismatch',
      severity: 'critical',
      detail,
    });
    mismatchDetails.push(detail);
  }

  // Manufacturer / Applicant check
  if (packMaker && officialMaker) {
    const mfgSim = calculateTextSimilarity(packMaker, officialMaker);
    const nPack = normalizeText(packMaker);
    const nOff = normalizeText(officialMaker);
    const matches = mfgSim >= 0.55 || nPack.includes(nOff) || nOff.includes(nPack);
    if (matches) {
      checks.push({
        field: 'manufacturer_or_applicant',
        label: 'Manufacturer / Holder',
        extractedValue: packMaker,
        officialValue: officialMaker,
        status: 'match',
        severity: 'info',
        detail: `Manufacturer/holder aligns with "${officialMaker}".`,
      });
    } else {
      const detail = `Manufacturer/holder on pack ("${packMaker}") differs from official holder ("${officialMaker}").`;
      checks.push({
        field: 'manufacturer_or_applicant',
        label: 'Manufacturer / Holder',
        extractedValue: packMaker,
        officialValue: officialMaker,
        status: 'mismatch',
        severity: 'critical',
        detail,
      });
      mismatchDetails.push(detail);
    }
  } else if (officialMaker) {
    checks.push({
      field: 'manufacturer_or_applicant',
      label: 'Manufacturer / Holder',
      extractedValue: packMaker,
      officialValue: officialMaker,
      status: 'missing',
      severity: 'info',
      detail: `Official holder is "${officialMaker}" (not extracted from pack).`,
    });
  }

  // 3. Active Ingredients Check (when both extracted and official record provide it)
  if (extracted.activeIngredients?.trim() && official.activeIngredients?.trim()) {
    const normExtIng = normalizeText(extracted.activeIngredients);
    const normOffIng = normalizeText(official.activeIngredients);
    const sim = calculateTextSimilarity(normExtIng, normOffIng);
    const matches = sim >= 0.5 || normExtIng.includes(normOffIng) || normOffIng.includes(normExtIng);
    if (matches) {
      checks.push({
        field: 'active_ingredients',
        label: 'Active Ingredients',
        extractedValue: extracted.activeIngredients,
        officialValue: official.activeIngredients,
        status: 'match',
        severity: 'info',
        detail: `Active ingredient matches "${official.activeIngredients}".`,
      });
    } else {
      const detail = `Active ingredient on pack ("${extracted.activeIngredients}") differs from official record ("${official.activeIngredients}").`;
      checks.push({
        field: 'active_ingredients',
        label: 'Active Ingredients',
        extractedValue: extracted.activeIngredients,
        officialValue: official.activeIngredients,
        status: 'mismatch',
        severity: 'critical',
        detail,
      });
      mismatchDetails.push(detail);
    }
  }

  // 4. Dosage Form Check
  if (extracted.dosageForm?.trim() && official.dosageForm?.trim()) {
    const nPackForm = normalizeText(extracted.dosageForm);
    const nOffForm = normalizeText(official.dosageForm);
    const matches = nPackForm.includes(nOffForm) || nOffForm.includes(nPackForm) || calculateTextSimilarity(nPackForm, nOffForm) >= 0.6;
    checks.push({
      field: 'dosage_form',
      label: 'Dosage Form',
      extractedValue: extracted.dosageForm,
      officialValue: official.dosageForm,
      status: matches ? 'match' : 'mismatch',
      severity: matches ? 'info' : 'warning',
      detail: matches
        ? `Dosage form matches "${official.dosageForm}".`
        : `Dosage form on pack ("${extracted.dosageForm}") differs from official record ("${official.dosageForm}").`,
    });
    if (!matches) {
      mismatchDetails.push(`Dosage form mismatch: pack "${extracted.dosageForm}" vs official "${official.dosageForm}".`);
    }
  }

  // 5. Strength Check
  if (extracted.strength?.trim() && official.strength?.trim()) {
    const pStr = normalizeStrengthToken(extracted.strength);
    const oStr = normalizeStrengthToken(official.strength);
    const matches = pStr === oStr || pStr.includes(oStr) || oStr.includes(pStr);
    if (matches) {
      checks.push({
        field: 'strength',
        label: 'Strength',
        extractedValue: extracted.strength,
        officialValue: official.strength,
        status: 'match',
        severity: 'info',
        detail: `Strength matches official record (${official.strength}).`,
      });
    } else {
      const detail = `Strength on pack ("${extracted.strength}") differs from official record ("${official.strength}").`;
      checks.push({
        field: 'strength',
        label: 'Strength',
        extractedValue: extracted.strength,
        officialValue: official.strength,
        status: 'mismatch',
        severity: 'critical',
        detail,
      });
      mismatchDetails.push(detail);
    }
  }

  // 6. Cross-Source Conflict Check (e.g. Green Book vs iRIMS for same registration number)
  for (const other of additionalOfficialRecords) {
    if (
      normalizeRegistrationNumber(other.registrationNumber) === normOfficialNo &&
      other.sourceId !== official.sourceId
    ) {
      const sim = calculateTextSimilarity(official.productName, other.productName);
      const nA = normalizeText(official.productName);
      const nB = normalizeText(other.productName);
      if (sim < 0.45 && !nA.includes(nB) && !nB.includes(nA)) {
        const detail = `Conflicting official source names for ${official.registrationNumber}: ${official.sourceName} reports "${official.productName}", whereas ${other.sourceName} reports "${other.productName}".`;
        checks.push({
          field: 'cross_source_conflict',
          label: 'Cross-Source Consistency',
          extractedValue: official.productName,
          officialValue: other.productName,
          status: 'mismatch',
          severity: 'warning',
          detail,
        });
        mismatchDetails.push(detail);
      }
    }
  }

  const hasCriticalMismatch = checks.some(
    (c) => c.status === 'mismatch' && c.severity === 'critical'
  );

  return { checks, hasCriticalMismatch, mismatchDetails };
}

/**
 * Evaluates batch formatting & printed pack expiry independently from NAFDAC registration expiry.
 * Never infers registration expiry from product's printed expiry date.
 */
export function evaluateBatchAndExpiryObservation(
  extracted: ExtractedVerificationAttributes,
  now = new Date()
): BatchAndExpiryObservation {
  const dateEval = evaluateDateStatus(extracted.expiryDate, extracted.manufactureDate, now);
  const observations: string[] = [];

  if (extracted.batchNumber?.trim()) {
    observations.push(
      `Batch/Lot code printed on pack: ${extracted.batchNumber.trim()}. Note: No public NAFDAC batch-level database exists, so batch validity cannot be confirmed without a recall notice or brand-owner check.`
    );
  } else {
    observations.push('No batch or lot number was extracted from the packaging.');
  }

  if (dateEval.isExpired) {
    observations.push(
      `Printed pack expiry date (${extracted.expiryDate}) is in the past. Do not consume or use expired products.`
    );
  } else if (extracted.expiryDate?.trim()) {
    observations.push(`Printed pack expiry date: ${extracted.expiryDate.trim()} (independent from NAFDAC license validity date).`);
  }

  if (dateEval.isFutureMfg) {
    observations.push('Printed manufacture date appears to be in the future.');
  }
  if (dateEval.isDateInconsistent) {
    observations.push('Printed manufacture and expiry dates appear chronologically inconsistent.');
  }
  if (dateEval.isAmbiguous) {
    observations.push('Printed expiry date format was ambiguous and could not be parsed cleanly.');
  }

  return {
    batchNumber: extracted.batchNumber?.trim() || undefined,
    expiryDate: extracted.expiryDate?.trim() || undefined,
    manufactureDate: extracted.manufactureDate?.trim() || undefined,
    isBatchVerifiedOfficially: false,
    isPackExpired: dateEval.isExpired,
    hasDateInconsistency: dateEval.flags.includes('DATE_ISSUE'),
    observations,
  };
}
