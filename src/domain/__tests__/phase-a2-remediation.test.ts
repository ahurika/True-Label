import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { evaluateVerdict } from '../verdict-engine';
import { compareMedicineStrengths } from '../strength-matching';
import { evaluatePackagingConsistency } from '../verification/consistency';
import { validateAlertProvenance } from '../alert-provenance';
import { validateRegistryRecordProvenance } from '../registry-provenance';
import { NafdacIRIMSAdapter } from '../providers/nafdac-irims-provider';
import * as dbIndex from '@/lib/db/index';
import {
  DbRegistryRecordRow,
  findRegistryRecordDetailed,
  mapDbRegistryRecordToEvidence,
  searchRegistryRecordsByNameDetailed,
} from '@/lib/db/repository';
import { createScanRecord, getScanRecord } from '@/lib/server/scan-store';
import { getShareRecordByToken } from '@/lib/server/share-store';
import { PATCH as handlePatchScanConfirm } from '@/app/api/scans/[id]/confirm/route';
import { POST as handlePostShare } from '@/app/api/shares/route';
import { ConfirmedPackInput } from '../types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const REF_NOW = new Date(Date.UTC(2026, 11, 16, 8, 0, 0)); // 16 Dec 2026

function makeOngoingRenewalDbRow(overrides?: Partial<DbRegistryRecordRow>): DbRegistryRecordRow {
  return {
    registrationNumber: 'B4-0953',
    productName: 'Amatem 20/120 Softgel',
    brand: 'Amatem',
    manufacturer: 'Softgel Healthcare Pvt Ltd, India',
    applicant: 'Elbe Pharma Nigeria Limited',
    category: 'medicine',
    status: 'active',
    sourceId: 'src-drugs-greenbook-2026',
    sourceUrl: 'https://greenbook.nafdac.gov.ng/products/details/9219',
    // Original 5-year date already passed (Feb 2026 < Dec 2026)
    registeredUntil: new Date('2026-02-24T00:00:00Z'),
    evidenceClassification: 'independently_verified_official',
    isProductionEligible: true,
    retrievedAt: new Date('2026-12-15T00:00:00Z'),
    lastVerifiedAt: new Date('2026-12-15T00:00:00Z'),
    verifiedAt: new Date('2026-12-15T00:00:00Z'),
    verifiedBy: 'pharm-auditor-02',
    fieldProvenance: {
      registrationNumber: 'B4-0953',
      productName: 'Amatem 20/120 Softgel',
      manufacturer: 'Softgel Healthcare Pvt Ltd, India',
      applicant: 'Elbe Pharma Nigeria Limited',
      portalStatus: 'Ongoing Renewal',
    },
    source: {
      name: 'NAFDAC Registered Human Medicines (Green Book)',
      coverage: 'partial',
    },
    ...overrides,
  };
}

describe('Phase A.2 Targeted Integrity Corrections', () => {
  // ────────────────────────────────────────────────────────────
  // CORRECTION 1: Repository mapping consistency
  // ────────────────────────────────────────────────────────────
  describe('Correction 1: Repository mapping consistency (number lookup vs. name search)', () => {
    it('preserves ongoing_renewal after initial 5-year date and keeps applicant distinct from manufacturer in name search (production & dev)', async () => {
      const dbRow = makeOngoingRenewalDbRow();
      vi.spyOn(dbIndex, 'isDatabaseConfigured').mockReturnValue(true);
      const findFirstSpy = vi
        .spyOn(dbIndex.prisma.registryRecord, 'findFirst')
        .mockResolvedValue(dbRow as never);
      const findManySpy = vi
        .spyOn(dbIndex.prisma.registryRecord, 'findMany')
        .mockResolvedValue([dbRow] as never);

      // 1. Production mode parity check
      vi.stubEnv('NODE_ENV', 'production');
      const byNumProd = await findRegistryRecordDetailed('B4-0953', 'medicine');
      const byNameProd = await searchRegistryRecordsByNameDetailed({
        productName: 'Amatem',
        category: 'medicine',
      });

      expect(findFirstSpy).toHaveBeenCalledTimes(1);
      expect(findManySpy).toHaveBeenCalledTimes(1);
      expect(byNumProd.record).not.toBeNull();
      expect(byNameProd.record).not.toBeNull();

      // Exact parity between number-based and name-based mapping
      expect(byNameProd.record).toEqual(byNumProd.record);
      expect(byNameProd.record?.status).toBe('ongoing_renewal');
      expect(byNameProd.record?.isExpired).toBe(false);
      expect(byNameProd.record?.applicant).toBe('Elbe Pharma Nigeria Limited');
      expect(byNameProd.record?.manufacturer).toBe('Softgel Healthcare Pvt Ltd, India');

      // 2. Non-production mode parity check
      vi.stubEnv('NODE_ENV', 'test');
      const byNumDev = await findRegistryRecordDetailed('B4-0953', 'medicine');
      const byNameDev = await searchRegistryRecordsByNameDetailed({
        productName: 'Amatem',
        category: 'medicine',
      });

      expect(byNameDev.record).toEqual(byNumDev.record);
      expect(byNameDev.record?.status).toBe('ongoing_renewal');
      expect(byNameDev.record?.isExpired).toBe(false);
      expect(byNameDev.record?.applicant).toBe('Elbe Pharma Nigeria Limited');
      expect(byNameDev.record?.manufacturer).toBe('Softgel Healthcare Pvt Ltd, India');
    });

    it('never treats unknown status as active and preserves expiry semantics for genuinely expired records', () => {
      const unknownRow = makeOngoingRenewalDbRow({
        status: 'unknown',
        registeredUntil: new Date('2029-12-31T00:00:00Z'),
        fieldProvenance: {
          registrationNumber: 'B4-0953',
          productName: 'Amatem 20/120 Softgel',
          applicant: 'Elbe Pharma Nigeria Limited',
        },
      });
      const mappedUnknown = mapDbRegistryRecordToEvidence(unknownRow, { now: REF_NOW });
      expect(mappedUnknown.status).toBe('unknown');
      expect(mappedUnknown.status).not.toBe('active');
      expect(mappedUnknown.isExpired).toBe(false);

      const genuinelyExpiredRow = makeOngoingRenewalDbRow({
        status: 'active',
        registeredUntil: new Date('2024-05-01T00:00:00Z'),
        fieldProvenance: {
          registrationNumber: 'B4-0953',
          productName: 'Amatem 20/120 Softgel',
          applicant: 'Elbe Pharma Nigeria Limited',
          portalStatus: 'Expired',
        },
      });
      const mappedExpired = mapDbRegistryRecordToEvidence(genuinelyExpiredRow, { now: REF_NOW });
      expect(mappedExpired.isExpired).toBe(true);
      expect(mappedExpired.status).not.toBe('ongoing_renewal');
    });
  });

  // ────────────────────────────────────────────────────────────
  // CORRECTION 2: Product identity, medicine strength & activeRecordFound gate
  // ────────────────────────────────────────────────────────────
  describe('Correction 2: Brand-only bypass removal, unit-aware strength, and activeRecordFound gate', () => {
    it('prevents brand-only pack input from producing registration_verified', () => {
      const brandOnlyPack: ConfirmedPackInput = {
        registrationNumber: 'A1-7128',
        isNumberConfirmedByUser: true,
        brand: 'McVities',
        productName: '',
        manufacturer: 'Pladis',
        isIdentityConfirmedByUser: true,
        category: 'food',
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: "McVitie's Digestives the original wheat biscuits",
          manufacturer: 'pladis Foods Nigeria Ltd',
          enteredAt: '2026-12-16T08:00:00Z',
        },
      };

      const res = evaluateVerdict(brandOnlyPack, null, null, {
        referenceNow: REF_NOW,
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
      });

      expect(res.verdict).toBe('could_not_verify');
      expect(res.verdict).not.toBe('registration_verified');
      expect(res.gateChecks.activeRecordFound).toBe(false);
    });

    it('rejects an unrelated product under the same brand in evaluateOfficialCheckInput', () => {
      const sameBrandWrongProduct: ConfirmedPackInput = {
        registrationNumber: 'A1-7128',
        isNumberConfirmedByUser: true,
        brand: 'McVities',
        productName: 'Lemon Dishwashing Liquid',
        manufacturer: 'Pladis',
        isIdentityConfirmedByUser: true,
        category: 'food',
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: "McVitie's Digestives the original wheat biscuits",
          manufacturer: 'pladis Foods Nigeria Ltd',
          enteredAt: '2026-12-16T08:00:00Z',
        },
      };

      const res = evaluateVerdict(sameBrandWrongProduct, null, null, {
        referenceNow: REF_NOW,
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
      });

      expect(res.verdict).toBe('suspicious_discrepancy');
      expect(res.verdict).not.toBe('registration_verified');
    });

    it('returns an inconclusive outcome when pack productName is missing altogether', () => {
      const missingNamePack: ConfirmedPackInput = {
        registrationNumber: 'A1-7128',
        isNumberConfirmedByUser: true,
        brand: '',
        productName: '   ',
        isIdentityConfirmedByUser: false,
        category: 'food',
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: "McVitie's Digestives",
          manufacturer: 'pladis Foods Nigeria Ltd',
          enteredAt: '2026-12-16T08:00:00Z',
        },
      };

      const res = evaluateVerdict(missingNamePack, null, null, {
        referenceNow: REF_NOW,
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
      });

      expect(res.verdict).toBe('could_not_verify');
      expect(res.reasonCode).toBe('UNCONFIRMED_CRITICAL_FIELD_MISSING');
    });

    it('compares medicine strengths with full numeric + unit fidelity across parser, consistency, and verdict engine', () => {
      // 1. Unit differences must NEVER match (500mcg vs 500mg)
      expect(compareMedicineStrengths('500mcg', '500mg').outcome).toBe('mismatched');
      // 2. Substring digits must NEVER match (1500mg vs 500mg)
      expect(compareMedicineStrengths('1500mg', '500mg').outcome).toBe('mismatched');
      // 3. Combination vs single component must NEVER match (20mg/120mg vs 20mg)
      expect(compareMedicineStrengths('20mg/120mg', '20mg').outcome).toBe('mismatched');

      // 4. Harmless spacing and separator variations MUST match
      expect(compareMedicineStrengths('20mg/120mg', '20 mg, 120 mg').outcome).toBe('matched');
      expect(compareMedicineStrengths('20/120 mg', '20mg + 120mg').outcome).toBe('matched');
      expect(compareMedicineStrengths('500 mg', '500mg').outcome).toBe('matched');
      expect(compareMedicineStrengths('500 µg', '500mcg').outcome).toBe('matched');
      expect(compareMedicineStrengths('125 mg / 5 ml', '125mg/5ml').outcome).toBe('matched');
      expect(compareMedicineStrengths('1,000 IU', '1000 iu').outcome).toBe('matched');

      // 5. Unparseable or unitless values return 'inconclusive' (never positive match)
      expect(compareMedicineStrengths('500', '500mg').outcome).toBe('inconclusive');
      expect(compareMedicineStrengths('Extra Strong', '500mg').outcome).toBe('inconclusive');
      expect(compareMedicineStrengths('See leaflet', 'See leaflet').outcome).toBe('inconclusive');

      // Consistency check: 1500mg vs 500mg and 20mg/120mg vs 20mg are critical mismatches
      const baseOfficial = {
        registrationNumber: '04-0411',
        productName: 'Paracetamol Tablets',
        category: 'medicine' as const,
        status: 'active' as const,
        isExpired: false,
        strength: '500mg',
        sourceId: 'src-gb',
        sourceName: 'NAFDAC Greenbook',
        sourceUrl: 'https://greenbook.nafdac.gov.ng/products/details/1',
        retrievedAt: '2026-12-15T00:00:00Z',
        evidenceClassification: 'independently_verified_official' as const,
        isOfficialSource: true,
        fieldProvenance: {
          registrationNumber: '04-0411',
          productName: 'Paracetamol Tablets',
        },
      };

      const subConsistency = evaluatePackagingConsistency(
        {
          registrationNumber: '04-0411',
          productName: 'Paracetamol Tablets',
          category: 'medicine',
          strength: '1500mg',
        },
        baseOfficial
      );
      expect(subConsistency.hasCriticalMismatch).toBe(true);
      expect(subConsistency.checks.find((c) => c.field === 'strength')?.status).toBe('mismatch');

      const unparseableConsistency = evaluatePackagingConsistency(
        {
          registrationNumber: '04-0411',
          productName: 'Paracetamol Tablets',
          category: 'medicine',
          strength: 'Maximum Strength Formula',
        },
        baseOfficial
      );
      expect(unparseableConsistency.checks.find((c) => c.field === 'strength')?.status).toBe(
        'missing'
      );

      // Verdict engine OfficialCheckInput checks: 500mcg vs 500mg -> mismatch; unparseable -> inconclusive
      const baseMedPack: ConfirmedPackInput = {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: 'Emzor',
        productName: 'Paracetamol Tablets',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        medicineStrength: '500mcg',
        isStrengthConfirmedByUser: true,
        officialCheck: {
          outcome: 'found',
          registerSearched: 'greenbook',
          productName: 'Emzor Paracetamol Tablets',
          applicant: 'Emzor Pharmaceutical Industries Ltd',
          strength: '500mg',
          status: 'active',
          enteredAt: '2026-12-16T08:00:00Z',
        },
      };
      const unitMismatchVerdict = evaluateVerdict(baseMedPack, null, null, {
        referenceNow: REF_NOW,
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
      });
      expect(unitMismatchVerdict.verdict).toBe('suspicious_discrepancy');

      const unparseableVerdict = evaluateVerdict(
        {
          ...baseMedPack,
          medicineStrength: 'Extra Strong',
        },
        null,
        null,
        {
          referenceNow: REF_NOW,
          preferConsumerVerdicts: true,
          allowAutomatedScan: true,
        }
      );
      expect(unparseableVerdict.verdict).toBe('could_not_verify');
      expect(unparseableVerdict.verdict).not.toBe('registration_verified');
    });

    it('calculates activeRecordFound strictly across active, expired, ongoing_renewal, and unknown statuses', () => {
      const makeMedInput = (
        status: 'active' | 'expired' | 'ongoing_renewal' | 'unknown'
      ): ConfirmedPackInput => ({
        registrationNumber: 'B4-0953',
        isNumberConfirmedByUser: true,
        brand: 'Amatem',
        productName: 'Amatem 20/120 Softgel',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        medicineStrength: '20mg/120mg',
        isStrengthConfirmedByUser: true,
        officialCheck: {
          outcome: 'found',
          registerSearched: 'greenbook',
          productName: 'Amatem 20/120 Softgel',
          applicant: 'Elbe Pharma Nigeria Limited',
          strength: '20 mg, 120 mg',
          status,
          enteredAt: '2026-12-16T08:00:00Z',
        },
      });

      const activeRes = evaluateVerdict(makeMedInput('active'), null, null, {
        referenceNow: REF_NOW,
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
      });
      expect(activeRes.verdict).toBe('registration_verified');
      expect(activeRes.gateChecks.activeRecordFound).toBe(true);

      const expiredRes = evaluateVerdict(makeMedInput('expired'), null, null, {
        referenceNow: REF_NOW,
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
      });
      expect(expiredRes.verdict).toBe('suspicious_discrepancy');
      expect(expiredRes.gateChecks.activeRecordFound).toBe(false);

      const renewalRes = evaluateVerdict(makeMedInput('ongoing_renewal'), null, null, {
        referenceNow: REF_NOW,
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
      });
      expect(renewalRes.verdict).toBe('registration_verified');
      expect(renewalRes.gateChecks.activeRecordFound).toBe(false);

      const unknownRes = evaluateVerdict(makeMedInput('unknown'), null, null, {
        referenceNow: REF_NOW,
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
      });
      expect(unknownRes.verdict).toBe('could_not_verify');
      expect(unknownRes.gateChecks.activeRecordFound).toBe(false);
    });
  });

  // ────────────────────────────────────────────────────────────
  // CORRECTION 3: Alert provenance security
  // ────────────────────────────────────────────────────────────
  describe('Correction 3: Alert provenance URL validation tightening', () => {
    const baseValidAlert = {
      alertNumber: 'Public Alert No. 042/2026',
      title: 'Public Alert No. 042/2026 – Recall of Batch X99',
      officialSourceUrl:
        'https://nafdac.gov.ng/public-alert-no-042-2026-recall-of-contaminated-syrup/',
      sourceUrl: 'https://nafdac.gov.ng/public-alert-no-042-2026-recall-of-contaminated-syrup/',
      retrievedAt: '2026-12-15T00:00:00Z',
      verifiedAt: '2026-12-15T00:00:00Z',
      verifiedBy: 'pv-reviewer-03',
      evidenceClassification: 'independently_verified_official' as const,
      isSyntheticFixture: false,
      isProductionEligible: true,
      batchNumbers: ['X99'],
    };

    it('rejects valid officialSourceUrl paired with a malicious or untrusted secondary sourceUrl', () => {
      const maliciousSecondary = validateAlertProvenance({
        ...baseValidAlert,
        officialSourceUrl:
          'https://nafdac.gov.ng/public-alert-no-042-2026-recall-of-contaminated-syrup/',
        sourceUrl: 'https://evil-phish.example.com/safety-alerts/recall-notice-2026-001',
      });
      expect(maliciousSecondary.isValid).toBe(false);

      const httpSecondary = validateAlertProvenance({
        ...baseValidAlert,
        officialSourceUrl:
          'https://nafdac.gov.ng/public-alert-no-042-2026-recall-of-contaminated-syrup/',
        sourceUrl: 'http://nafdac.gov.ng/public-alert-no-042-2026-recall-of-contaminated-syrup/',
      });
      expect(httpSecondary.isValid).toBe(false);
    });

    it('rejects WordPress category/archive URLs, non-primary NAFDAC subdomains, double-encoded traversal, nested prefixes, and file extensions', () => {
      const rejectedUrls = [
        // Category & archive URLs
        'https://nafdac.gov.ng/category/recalls-and-alerts/public-alert-no-042-2026/',
        'https://nafdac.gov.ng/category/public-alerts/public-alert-no-042-2026/',
        'https://www.nafdac.gov.ng/tag/recalls-and-alerts/',
        'https://nafdac.gov.ng/page/2/',
        // Non-primary NAFDAC subdomains (not valid alert publication hosts)
        'https://greenbook.nafdac.gov.ng/safety-alerts/recall-notice-2026-042',
        'https://registration.nafdac.gov.ng/safety-alerts/recall-notice-2026-042',
        'https://services.nafdac.gov.ng/alerts/recall-notice-2026-042',
        // Double-encoded traversal & percent-encoded characters
        'https://nafdac.gov.ng/safety-alerts/%252e%252e%252fwp-admin/recall-notice-2026',
        'https://nafdac.gov.ng/%252e%252e/public-alert-no-042-2026-recall/',
        'https://nafdac.gov.ng/safety-alerts/recall%20notice%202026%20042',
        // Nested paths under approved prefixes
        'https://nafdac.gov.ng/safety-alerts/2026/sub/recall-notice-2026-042',
        'https://nafdac.gov.ng/public-alerts/archive/deep/recall-notice-2026-042',
        // File extensions or invalid notice leaves
        'https://nafdac.gov.ng/safety-alerts/recall-notice-2026-042.php',
        'https://nafdac.gov.ng/safety-alerts/recall-notice-2026-042.pdf',
        'https://nafdac.gov.ng/safety-alerts/recall.exe',
        'https://nafdac.gov.ng/safety-alerts/notice',
      ];

      for (const badUrl of rejectedUrls) {
        const res = validateAlertProvenance({
          ...baseValidAlert,
          officialSourceUrl: badUrl,
          sourceUrl: badUrl,
        });
        expect(res.isValid, `Expected alert URL to be rejected: ${badUrl}`).toBe(false);
      }
    });

    it('continues accepting valid official recall notice URLs and valid registry subdomain provenance', () => {
      const validAlertUrls = [
        'https://nafdac.gov.ng/safety-alerts/recall-notice-2026-042',
        'https://www.nafdac.gov.ng/public-alerts/public-alert-no-042-2026',
        'https://nafdac.gov.ng/public-alert-no-042-2026-recall-of-contaminated-syrup/',
        'https://www.nafdac.gov.ng/2026/11/public-alert-no-038-2026-falsified-antimalarial/',
      ];

      for (const validUrl of validAlertUrls) {
        const res = validateAlertProvenance({
          ...baseValidAlert,
          officialSourceUrl: validUrl,
          sourceUrl: validUrl,
        });
        expect(res.isValid, `Expected valid official recall URL to pass: ${validUrl}`).toBe(true);
      }

      // Registry record provenance on registration.nafdac.gov.ng and greenbook.nafdac.gov.ng remains intact
      const regProv = validateRegistryRecordProvenance({
        registrationNumber: 'A1-7128',
        productName: "McVitie's Digestives",
        manufacturer: 'pladis Foods Nigeria Ltd',
        sourceUrl: 'https://registration.nafdac.gov.ng/Home/VerifyProduct?nafdacNo=A1-7128',
        verifiedAt: '2026-12-15T00:00:00Z',
        verifiedBy: 'food-auditor-01',
        evidenceClassification: 'independently_verified_official',
        isProductionEligible: true,
        fieldProvenance: {
          registrationNumber: 'A1-7128',
          productName: "McVitie's Digestives",
          manufacturer: 'pladis Foods Nigeria Ltd',
        },
      });
      expect(regProv.isValid).toBe(true);
    });
  });

  // ────────────────────────────────────────────────────────────
  // CORRECTION 4: Applicant & expiryFormatPreference across API boundaries
  // ────────────────────────────────────────────────────────────
  describe('Correction 4: Applicant data & expiryFormatPreference preservation across API boundaries', () => {
    it('preserves applicant and expiryFormatPreference distinctly from manufacturer in PATCH /api/scans/[id]/confirm', async () => {
      const scan = await createScanRecord(true);

      const req = new NextRequest(`http://localhost:3000/api/scans/${scan.id}/confirm`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registrationNumber: 'B4-0953',
          isNumberConfirmedByUser: true,
          brand: 'Amatem',
          productName: 'Amatem 20/120 Softgel',
          manufacturer: 'Softgel Healthcare Pvt Ltd, India',
          applicant: 'Elbe Pharma Nigeria Limited',
          isIdentityConfirmedByUser: true,
          category: 'medicine',
          medicineStrength: '20mg/120mg',
          isStrengthConfirmedByUser: true,
          expiryDate: '131026',
          expiryFormatPreference: 'DDMMYY',
          isManuallyEntered: true,
        }),
      });

      const res = await handlePatchScanConfirm(req, {
        params: Promise.resolve({ id: scan.id }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);

      const stored = await getScanRecord(scan.id);
      expect(stored?.confirmedInput?.manufacturer).toBe('Softgel Healthcare Pvt Ltd, India');
      expect(stored?.confirmedInput?.applicant).toBe('Elbe Pharma Nigeria Limited');
      expect(stored?.confirmedInput?.expiryFormatPreference).toBe('DDMMYY');
      expect(body.result.expiryEvaluation?.isAmbiguous).toBe(false);
      expect(body.result.expiryEvaluation?.isExpired).toBe(true);
    });

    it('preserves applicant mismatch as suspicious_discrepancy during POST /api/shares server recomputation and keeps manufacturer distinct', async () => {
      const shareReq = new NextRequest('http://localhost:3000/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferConsumerVerdicts: true,
          confirmedPack: {
            registrationNumber: 'B4-0953',
            brand: 'Amatem',
            productName: 'Amatem 20/120 Softgel',
            manufacturer: 'Softgel Healthcare Pvt Ltd, India',
            applicant: 'Unrelated Counterfeit Importer Ltd',
            category: 'medicine',
            medicineStrength: '20mg/120mg',
            expiryDate: '131026',
            expiryFormatPreference: 'DDMMYY',
            isNumberConfirmedByUser: true,
            isIdentityConfirmedByUser: true,
            isStrengthConfirmedByUser: true,
            officialCheck: {
              outcome: 'found',
              registerSearched: 'greenbook',
              productName: 'Amatem 20/120 Softgel',
              applicant: 'Elbe Pharma Nigeria Limited',
              strength: '20 mg, 120 mg',
              status: 'active',
              enteredAt: '2026-12-16T08:00:00Z',
            },
          },
        }),
      });

      const shareRes = await handlePostShare(shareReq);
      expect(shareRes.status).toBe(200);
      const shareJson = await shareRes.json();
      expect(shareJson.success).toBe(true);
      expect(shareJson.token).toBeTruthy();

      const storedShare = await getShareRecordByToken(shareJson.token);
      expect(storedShare).not.toBeNull();
      // Manufacturer and applicant remain distinct in stored share record
      expect(storedShare?.confirmedPack.manufacturer).toBe('Softgel Healthcare Pvt Ltd, India');
      expect(storedShare?.confirmedPack.applicant).toBe('Unrelated Counterfeit Importer Ltd');
      expect(storedShare?.confirmedPack.expiryFormatPreference).toBe('DDMMYY');
      // Applicant mismatch MUST NOT disappear during share recomputation!
      expect(storedShare?.verdictResult.verdict).toBe('suspicious_discrepancy');
      expect(storedShare?.verdictResult.verdict).not.toBe('registration_verified');
      // And expiryFormatPreference survived recomputation (resolved unambiguous DDMMYY)
      expect(storedShare?.verdictResult.expiryEvaluation?.isAmbiguous).toBe(false);
    });

    it('records iRIMS holder under applicant provenance rather than manufacturer provenance', () => {
      const irims = new NafdacIRIMSAdapter();
      const record = irims.mapPayloadToRecord(
        {
          success: true,
          status: 'valid',
          data: {
            registration_no: 'B4-0953',
            brand_name: 'Amatem',
            common_name: 'Amatem 20/120 Softgel',
            dosage_form: 'Capsule',
            holder: 'Elbe Pharma Nigeria Limited',
            expiry_date: '2029-02-24',
          },
        },
        'B4-0953',
        '2026-12-16T08:00:00Z',
        'https://services.nafdac.gov.ng/api',
        'medicine'
      );

      expect(record.applicant).toBe('Elbe Pharma Nigeria Limited');
      expect(record.manufacturer).toBeUndefined();
      expect(record.fieldProvenance?.applicant).toBe('Elbe Pharma Nigeria Limited');
      expect(record.fieldProvenance?.manufacturer).toBeUndefined();
    });
  });
});
