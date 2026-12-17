import { describe, it, expect, vi, afterEach } from 'vitest';
import { matchIdentity } from '../identity-matching';
import { evaluateVerdict } from '../verdict-engine';
import { validateAlertProvenance } from '../alert-provenance';
import { validateRegistryRecordProvenance } from '../registry-provenance';
import { NafdacGreenbookProvider } from '../providers/nafdac-greenbook-provider';
import { VerificationOrchestrator } from '../providers/verification-orchestrator';
import {
  ConfirmedPackInput,
  MatchedAlertEvidence,
  RegistryRecordEvidence,
} from '../types';
import {
  IProductRegistrationProvider,
  ISafetyAlertProvider,
} from '../providers/types';

afterEach(() => {
  vi.unstubAllEnvs();
});

const VERIFIED_EMZOR_RECORD: RegistryRecordEvidence = {
  registrationNumber: '04-0411',
  productName: 'Paracetamol Tablets 500mg',
  brand: 'Emzor',
  manufacturer: 'Emzor Pharmaceutical Industries Ltd',
  category: 'medicine',
  status: 'active',
  sourceCoverage: 'partial',
  recordCompleteness: 'complete',
  sourceId: 'src-drugs-greenbook-2026',
  sourceName: 'NAFDAC Green Book',
  sourceUrl: 'https://greenbook.nafdac.gov.ng/products/details/5863',
  retrievedAt: '2026-12-01T00:00:00Z',
  lastVerifiedAt: '2026-12-01T00:00:00Z',
  verifiedAt: '2026-12-01T00:00:00Z',
  verifiedBy: 'pharm-auditor-01',
  evidenceClassification: 'independently_verified_official',
  isProductionEligible: true,
  fieldProvenance: {
    registrationNumber: '04-0411',
    productName: 'Paracetamol Tablets 500mg',
    manufacturer: 'Emzor Pharmaceutical Industries Ltd',
  },
};

describe('Phase A Verification Integrity Corrections', () => {
  describe('Task 1: Product Identity Matching & Product-Name Mismatch Bypass Fix', () => {
    it('blocks product-name mismatch even when optional brand and manufacturer are omitted', () => {
      vi.stubEnv('NODE_ENV', 'production');

      const packWithWrongProduct: ConfirmedPackInput = {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: '',
        productName: 'Amoxicillin Capsules 500mg',
        manufacturer: undefined,
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        medicineStrength: '500mg',
        isStrengthConfirmedByUser: true,
      };

      const idRes = matchIdentity(
        packWithWrongProduct.brand,
        packWithWrongProduct.productName,
        packWithWrongProduct.manufacturer,
        VERIFIED_EMZOR_RECORD.brand,
        VERIFIED_EMZOR_RECORD.productName,
        VERIFIED_EMZOR_RECORD.manufacturer,
        {
          packRegistrationNumber: '04-0411',
          recordRegistrationNumber: '04-0411',
        }
      );

      expect(idRes.productNameOutcome).toBe('mismatched');
      expect(idRes.brandOutcome).toBe('not_provided');
      expect(idRes.manufacturerOutcome).toBe('not_provided');
      expect(idRes.brandMatches).toBe(false);
      expect(idRes.manufacturerMatches).toBe(false);
      expect(idRes.isMaterialMismatch).toBe(true);
      expect(idRes.overallIdentityMatch).toBe(false);

      const verdict = evaluateVerdict(packWithWrongProduct, null, VERIFIED_EMZOR_RECORD, {
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
        referenceNow: new Date('2026-12-15T00:00:00Z'),
      });

      expect(verdict.verdict).toBe('suspicious_discrepancy');
      expect(verdict.verdict).not.toBe('registration_verified');
    });

    it('does not treat missing optional brand or manufacturer as a mismatch OR as a positive field match', () => {
      vi.stubEnv('NODE_ENV', 'production');

      const packMissingBrandAndMaker: ConfirmedPackInput = {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: '',
        productName: 'Paracetamol Tablets 500mg',
        manufacturer: undefined,
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        medicineStrength: '500mg',
        isStrengthConfirmedByUser: true,
      };

      const idRes = matchIdentity(
        '',
        'Paracetamol Tablets 500mg',
        undefined,
        'Emzor',
        'Paracetamol Tablets 500mg',
        'Emzor Pharmaceutical Industries Ltd'
      );

      expect(idRes.brandOutcome).toBe('not_provided');
      expect(idRes.manufacturerOutcome).toBe('not_provided');
      expect(idRes.brandMatches).toBe(false);
      expect(idRes.manufacturerMatches).toBe(false);
      expect(idRes.productNameMatches).toBe(true);
      expect(idRes.isMaterialMismatch).toBe(false);
      expect(idRes.overallIdentityMatch).toBe(true);

      const verdict = evaluateVerdict(packMissingBrandAndMaker, null, VERIFIED_EMZOR_RECORD, {
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
        referenceNow: new Date('2026-12-15T00:00:00Z'),
      });

      expect(verdict.verdict).toBe('registration_verified');
      // gateChecks.brandMatches reflects actual evidence (false when brand was omitted)
      expect(verdict.gateChecks.brandMatches).toBe(false);
    });

    it('does not award registration_verified when pack productName is completely missing (NRN-only input)', () => {
      const nrnOnlyInput: ConfirmedPackInput = {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: '',
        productName: '',
        isIdentityConfirmedByUser: false,
        category: 'medicine',
      };

      const verdict = evaluateVerdict(nrnOnlyInput, null, VERIFIED_EMZOR_RECORD, {
        preferConsumerVerdicts: true,
        allowAutomatedScan: true,
        referenceNow: new Date('2026-12-15T00:00:00Z'),
      });

      expect(verdict.verdict).toBe('could_not_verify');
      expect(verdict.registryRecord?.registrationNumber).toBe('04-0411');
    });

    it('preserves legitimate product naming variations (pluralization, unit spacing, word order, brand prefix)', () => {
      // NAPAMS real product variation: "McVities" + "Digestive the original" vs "McVitie's Digestives the original wheat biscuits"
      const mcvities = matchIdentity(
        'McVities',
        'Digestive the original',
        'Pladis',
        undefined,
        "McVitie's Digestives the original wheat biscuits",
        'pladis Foods Nigeria Ltd'
      );
      expect(mcvities.brandMatches).toBe(true);
      expect(mcvities.productNameMatches).toBe(true);
      expect(mcvities.manufacturerMatches).toBe(true);
      expect(mcvities.overallIdentityMatch).toBe(true);

      // Word order & unit spacing variation: "Paracetamol 500 mg Tablet" vs "Paracetamol Tablets 500mg"
      const reordered = matchIdentity(
        'Emzor',
        'Paracetamol 500 mg Tablet',
        undefined,
        'Emzor',
        'Paracetamol Tablets 500mg',
        'Emzor Pharmaceutical Industries Ltd'
      );
      expect(reordered.productNameMatches).toBe(true);
      expect(reordered.overallIdentityMatch).toBe(true);
    });
  });

  describe('Task 2: NAPAMS Provenance (registration.nafdac.gov.ng)', () => {
    it('accepts valid HTTPS registration.nafdac.gov.ng product verification URLs in production', () => {
      vi.stubEnv('NODE_ENV', 'production');

      const napamsRecord = {
        registrationNumber: 'A1-7128',
        productName: "McVitie's Digestives the original wheat biscuits",
        manufacturer: 'pladis Foods Nigeria Ltd',
        sourceUrl: 'https://registration.nafdac.gov.ng/Home/VerifyProduct?nafdacNo=A1-7128',
        retrievedAt: '2026-12-15T00:00:00Z',
        lastVerifiedAt: '2026-12-15T00:00:00Z',
        verifiedAt: '2026-12-15T00:00:00Z',
        verifiedBy: 'food-registry-auditor-01',
        evidenceClassification: 'independently_verified_official' as const,
        isProductionEligible: true,
        fieldProvenance: {
          registrationNumber: 'A1-7128',
          productName: "McVitie's Digestives the original wheat biscuits",
          manufacturer: 'pladis Foods Nigeria Ltd',
        },
      };

      const prov = validateRegistryRecordProvenance(napamsRecord);
      expect(prov.isValid).toBe(true);
      expect(prov.reasons).toEqual([]);
    });

    it('rejects HTTP, lookalike domains, unauthorized subdomains, userinfo, non-443 ports, and generic /Home links', () => {
      const invalidUrls = [
        'http://registration.nafdac.gov.ng/Home/VerifyProduct?nafdacNo=A1-7128',
        'https://registration-nafdac.gov.ng/Home/VerifyProduct?nafdacNo=A1-7128',
        'https://registration.nafdac.gov.ng.attacker.com/Home/VerifyProduct',
        'https://evil.registration.nafdac.gov.ng/Home/VerifyProduct',
        'https://napams.nafdac.gov.ng/Home/VerifyProduct',
        'https://admin:secret@registration.nafdac.gov.ng/Home/VerifyProduct',
        'https://registration.nafdac.gov.ng:8443/Home/VerifyProduct',
        'https://registration.nafdac.gov.ng/Home#verify',
        'https://registration.nafdac.gov.ng/Home/..%2f..%2fadmin',
      ];

      for (const badUrl of invalidUrls) {
        const res = validateRegistryRecordProvenance({
          registrationNumber: 'A1-7128',
          productName: "McVitie's Digestives",
          manufacturer: 'pladis Foods Nigeria Ltd',
          sourceUrl: badUrl,
          verifiedAt: '2026-12-15T00:00:00Z',
          verifiedBy: 'food-registry-auditor-01',
          evidenceClassification: 'independently_verified_official',
          isProductionEligible: true,
          fieldProvenance: {
            registrationNumber: 'A1-7128',
            productName: "McVitie's Digestives",
            manufacturer: 'pladis Foods Nigeria Ltd',
          },
        });
        expect(res.isValid, `Expected URL to be rejected: ${badUrl}`).toBe(false);
      }
    });
  });

  describe('Task 3: Recall URL Validation (WordPress Root-Slug Notice URLs in Production)', () => {
    it('allows legitimate root-slug and date-archived WordPress recall URLs on nafdac.gov.ng in production mode', () => {
      vi.stubEnv('NODE_ENV', 'production');

      const validUrls = [
        'https://nafdac.gov.ng/public-alert-no-041-2026-alert-on-falsified-amatem-softgel/',
        'https://www.nafdac.gov.ng/recall-of-contaminated-pediatric-syrup-batch-2026/',
        'https://nafdac.gov.ng/2026/11/public-alert-no-038-2026-unregistered-table-water/',
      ];

      for (const url of validUrls) {
        const prov = validateAlertProvenance({
          alertNumber: 'Public Alert No. 041/2026',
          title: 'Public Alert No. 041/2026 – Alert on Falsified Amatem Softgel',
          sourceUrl: url,
          officialSourceUrl: url,
          retrievedAt: '2026-12-15T00:00:00Z',
          verifiedAt: '2026-12-15T00:00:00Z',
          verifiedBy: 'pv-auditor-02',
          evidenceClassification: 'independently_verified_official',
          isSyntheticFixture: false,
          isProductionEligible: true,
          batchNumbers: ['BAD-BATCH-77'],
        });

        expect(prov.isValid, `Expected legitimate recall URL to pass: ${url}`).toBe(true);
      }

      // Confirm end-to-end production verdict triggers safety_alert on root-slug recall URL
      const alertMatch: MatchedAlertEvidence = {
        alertId: 'alert-041-2026',
        alertNumber: 'Public Alert No. 041/2026',
        title: 'Alert on Falsified Batch BAD-BATCH-77',
        matchedField: 'batch_number',
        matchedValue: 'BAD-BATCH-77',
        ruleUsed: 'exact_batch',
        sourceUrl: 'https://nafdac.gov.ng/public-alert-no-041-2026-alert-on-falsified-amatem-softgel/',
        officialSourceUrl:
          'https://nafdac.gov.ng/public-alert-no-041-2026-alert-on-falsified-amatem-softgel/',
        retrievedAt: '2026-12-15T00:00:00Z',
        lastReviewDate: '2026-12-15T00:00:00Z',
        verifiedAt: '2026-12-15T00:00:00Z',
        verifiedBy: 'pv-auditor-02',
        evidenceClassification: 'independently_verified_official',
        isSyntheticFixture: false,
        isProductionEligible: true,
      };

      const verdict = evaluateVerdict(
        {
          registrationNumber: 'B4-0953',
          isNumberConfirmedByUser: true,
          brand: 'Amatem',
          productName: 'Amatem 20/120 Softgel',
          batchNumber: 'BAD-BATCH-77',
          isIdentityConfirmedByUser: true,
          category: 'medicine',
          medicineStrength: '20mg/120mg',
          isStrengthConfirmedByUser: true,
        },
        alertMatch,
        null,
        { preferConsumerVerdicts: true, allowAutomatedScan: true }
      );

      expect(verdict.verdict).toBe('safety_alert');
    });

    it('rejects generic WordPress pages, category listings, wp-admin/wp-json, path traversals, and lookalike hosts', () => {
      const invalidAlertUrls = [
        'https://nafdac.gov.ng/category/recalls-and-alerts/',
        'https://nafdac.gov.ng/recalls-and-alerts/',
        'https://nafdac.gov.ng/about-nafdac-mandate-and-vision/',
        'https://nafdac.gov.ng/our-services/pharmacovigilance-post-market-surveillance/',
        'https://nafdac.gov.ng/wp-admin/post.php?action=edit',
        'https://nafdac.gov.ng/wp-json/wp/v2/posts',
        'https://nafdac.gov.ng/safety-alerts/..%2f..%2fetc/passwd',
        'https://nafdac.gov.ng//public-alert-double-slash-recall/',
        'http://nafdac.gov.ng/public-alert-no-041-2026-recall/',
        'https://nafdac-gov.ng/public-alert-no-041-2026-recall/',
      ];

      for (const badUrl of invalidAlertUrls) {
        const prov = validateAlertProvenance({
          alertNumber: 'Public Alert No. 041/2026',
          title: 'Invalid URL test',
          sourceUrl: badUrl,
          officialSourceUrl: badUrl,
          retrievedAt: '2026-12-15T00:00:00Z',
          verifiedAt: '2026-12-15T00:00:00Z',
          verifiedBy: 'pv-auditor-02',
          evidenceClassification: 'independently_verified_official',
          isSyntheticFixture: false,
          isProductionEligible: true,
          batchNumbers: ['BAD-BATCH-77'],
        });
        expect(prov.isValid, `Expected URL to be rejected: ${badUrl}`).toBe(false);
      }
    });
  });

  describe('Task 4: Applicant vs. Manufacturer Separation & Ongoing Renewal Status', () => {
    it('maps Greenbook row B4-0953 with distinct applicant, undefined manufacturer, and explicit ongoing_renewal status', () => {
      const provider = new NafdacGreenbookProvider();
      const mapped = provider.mapRowToRecord(
        {
          product_id: 9219,
          product_name: 'Amatem 20/120 Softgel',
          NAFDAC: 'B4-0953',
          strength: '20 mg, 120 mg',
          approval_date: '2021-02-25',
          expiry_date: '2026-02-24',
          status: 'Ongoing Renewal',
          ingredient: { ingredient_name: 'Artemether, Lumefantrine' },
          form: { name: 'Capsule' },
          route: { name: 'Oral' },
          applicant: { name: 'Elbe Pharma Nigeria Limited' },
          product_category: { name: 'Drugs' },
        },
        '2026-12-15T12:00:00Z',
        'B4-0953',
        'medicine'
      );

      // 1. Applicant and Manufacturer remain strictly separate
      expect(mapped.applicant).toBe('Elbe Pharma Nigeria Limited');
      expect(mapped.manufacturer).toBeUndefined();

      // 2. Ongoing Renewal is NEVER silently converted to 'active' and NEVER marked expired
      expect(mapped.status).toBe('ongoing_renewal');
      expect(mapped.isExpired).toBe(false);
    });

    it('verifies imported medicine cleanly when physical manufacturer on pack differs from Nigerian applicant on Greenbook', async () => {
      vi.stubEnv('NODE_ENV', 'production');

      const gbProvider = new NafdacGreenbookProvider();
      const amatemRecord = gbProvider.mapRowToRecord(
        {
          product_id: 9219,
          product_name: 'Amatem 20/120 Softgel',
          NAFDAC: 'B4-0953',
          strength: '20 mg, 120 mg',
          approval_date: '2021-02-25',
          expiry_date: '2026-02-24',
          status: 'Ongoing Renewal',
          ingredient: { ingredient_name: 'Artemether, Lumefantrine' },
          form: { name: 'Capsule' },
          route: { name: 'Oral' },
          applicant: { name: 'Elbe Pharma Nigeria Limited' },
          product_category: { name: 'Drugs' },
        },
        '2026-12-15T12:00:00Z',
        'B4-0953',
        'medicine'
      );

      const stubRegProvider: IProductRegistrationProvider = {
        id: 'stub-greenbook',
        name: 'Stub Greenbook',
        coverage: 'partial',
        isLiveOfficialApi: false,
        usesCuratedOfficialSources: true,
        lookupByNumber: async () => ({
          providerId: 'stub-greenbook',
          providerName: 'Stub Greenbook',
          status: 'matched',
          record: amatemRecord,
          checkedAt: '2026-12-15T12:00:00Z',
          latencyMs: 1,
          sourceCoverage: 'partial',
        }),
        searchByName: async () => ({
          providerId: 'stub-greenbook',
          providerName: 'Stub Greenbook',
          status: 'not_found',
          checkedAt: '2026-12-15T12:00:00Z',
          latencyMs: 1,
          sourceCoverage: 'partial',
        }),
      };

      const stubAlertProvider: ISafetyAlertProvider = {
        id: 'stub-alerts',
        name: 'Stub Alerts',
        findAlerts: async () => ({
          providerId: 'stub-alerts',
          providerName: 'Stub Alerts',
          status: 'no_alert',
          totalAlertsIndexed: 0,
          indexFreshnessDate: '2026-12-15T00:00:00Z',
          checkedAt: '2026-12-15T12:00:00Z',
          latencyMs: 1,
        }),
      };

      const orchestrator = new VerificationOrchestrator({
        registrationProviders: [stubRegProvider],
        alertProvider: stubAlertProvider,
      });

      const response = await orchestrator.verify(
        {
          registrationNumber: 'B4-0953',
          isNumberConfirmedByUser: true,
          brand: 'Amatem',
          productName: 'Amatem 20/120 Softgel',
          // Foreign physical manufacturing site printed on carton differs from Nigerian Applicant Name!
          manufacturer: 'Softgel Healthcare Pvt Ltd, India',
          medicineStrength: '20mg/120mg',
          isStrengthConfirmedByUser: true,
          isIdentityConfirmedByUser: true,
          category: 'medicine',
          persistAudit: false,
        },
        {
          preferConsumerVerdicts: true,
          allowAutomatedScan: true,
          referenceNow: new Date('2026-12-15T12:00:00Z'),
        }
      );

      expect(response.verdict).toBe('registration_verified');
      expect(response.structured.registrationStatus).toBe('REGISTERED');
      expect(
        response.structured.consistencyChecks.some((c) => c.status === 'mismatch')
      ).toBe(false);
      // Not marked fully active in gateChecks, and explicitly described as Ongoing Renewal
      expect(response.gateChecks.activeRecordFound).toBe(false);
      expect(response.registryRecord?.status).toBe('ongoing_renewal');
      expect(response.explanation).toContain('Ongoing Renewal');
      expect(response.explanation).toContain('not expired');
    });

    it('flags discrepancy when pack explicitly claims a conflicting Applicant Name', () => {
      const gbProvider = new NafdacGreenbookProvider();
      const amatemRecord = gbProvider.mapRowToRecord(
        {
          product_id: 9219,
          product_name: 'Amatem 20/120 Softgel',
          NAFDAC: 'B4-0953',
          status: 'Active',
          applicant: { name: 'Elbe Pharma Nigeria Limited' },
          product_category: { name: 'Drugs' },
        },
        '2026-12-15T12:00:00Z',
        'B4-0953',
        'medicine'
      );

      const verdict = evaluateVerdict(
        {
          registrationNumber: 'B4-0953',
          isNumberConfirmedByUser: true,
          brand: 'Amatem',
          productName: 'Amatem 20/120 Softgel',
          applicant: 'Unrelated Importer Holdings Ltd',
          medicineStrength: '20mg/120mg',
          isStrengthConfirmedByUser: true,
          isIdentityConfirmedByUser: true,
          category: 'medicine',
        },
        null,
        {
          ...amatemRecord,
          sourceCoverage: 'partial',
          isProductionEligible: true,
        },
        { preferConsumerVerdicts: true, allowAutomatedScan: true }
      );

      expect(verdict.verdict).toBe('suspicious_discrepancy');
    });
  });
});
