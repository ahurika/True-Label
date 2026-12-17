import { describe, it, expect, vi, afterEach } from 'vitest';
import { Gs1TraceabilityProvider } from '../gs1-traceability-provider';
import { NafdacMasAuthenticationProvider } from '../mas-authentication-provider';
import { StatutoryRegistryProvider } from '../statutory-registry-provider';
import { VerificationOrchestrator } from '../verification-orchestrator';
import { evaluateVerdict } from '../../verdict-engine';
import { REASON_CODES } from '../../reason-codes';
import {
  ConfirmedPackInput,
  RegistryRecordEvidence,
  MatchedAlertEvidence,
} from '../../types';
import { IProductRegistrationProvider, RegistrationProviderResult } from '../types';

describe('Critical Verification Integrity Remediation Tests', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 1. Valid GS1 barcode with serial but no resolver -> structure_valid
  // ──────────────────────────────────────────────────────────────────────────
  it('1. Returns structure_valid (never verified_traceable) when GS1 barcode has serial but no live resolver API', async () => {
    const provider = new Gs1TraceabilityProvider();
    const result = await provider.resolveTraceability({
      rawBarcode: '(01)06151100000002(17)261130(10)B2024X(21)SN12345678',
    });

    expect(result.status).toBe('structure_valid');
    expect(result.status).not.toBe('verified_traceable');
    expect(result.message).toContain('local parse');
    expect(result.parsedData?.serialNumber).toBe('SN12345678');

    const verdict = evaluateVerdict(
      {
        registrationNumber: 'A0-1234',
        isNumberConfirmedByUser: true,
        isIdentityConfirmedByUser: true,
        brand: 'Golden Penny',
        productName: 'Semovita (Fortified Wheat Flour)',
        category: 'food',
        barcodeData: '(01)06151100000002(17)261130(10)B2024X(21)SN12345678',
      },
      null,
      null,
      {
        traceabilityResult: result,
        allowAutomatedScan: true,
        preferConsumerVerdicts: true,
      }
    );

    expect(verdict.verdict).not.toBe('authentication_confirmed');
    const traceRef = verdict.evidenceReferences.find((r) => r.type === 'traceability');
    expect(traceRef).toBeDefined();
    expect(traceRef?.finding).toContain('local parse');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 2. Nigerian prefix 615 -> does not invent brand owner
  // ──────────────────────────────────────────────────────────────────────────
  it('2. Does not infer brand owner from Nigerian prefix 615 without authoritative resolver', async () => {
    const provider = new Gs1TraceabilityProvider();
    const result = await provider.resolveTraceability({
      rawBarcode: '(01)06151100000002(17)261130(10)B2024X(21)SN12345678',
    });

    expect(result.brandOwner).toBeUndefined();
    expect(result.brandOwner).not.toBe('GS1 Nigeria Member Enterprise');
    expect(result.countryOfOrigin).toBe('Nigeria (GS1 Prefix 615)');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 3. Standard scan with registration number uses unified orchestrator
  // ──────────────────────────────────────────────────────────────────────────
  it('3. Standard scan with registration number runs through unified orchestrator and aggregates evidence', async () => {
    const orchestrator = new VerificationOrchestrator();
    const response = await orchestrator.verify({
      registrationNumber: 'A0-1234',
      isNumberConfirmedByUser: true,
      brand: 'Golden Penny',
      productName: 'Semovita (Fortified Wheat Flour)',
      manufacturer: 'Flour Mills of Nigeria Plc',
      isIdentityConfirmedByUser: true,
      category: 'food',
    });

    expect(response.evidence).toBeDefined();
    expect(response.evidence.registrationResult?.status).toBe('matched');
    expect(response.verdictNumber).toBe(1);
    expect(response.verdictDefinition.title).toBe('Registered and matches');
    expect(response.mandatoryCaveat).toBe(true);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 4. Manual entry uses unified orchestrator
  // ──────────────────────────────────────────────────────────────────────────
  it('4. Manual entry runs through unified orchestrator and returns complete evidence envelope', async () => {
    const orchestrator = new VerificationOrchestrator();
    const response = await orchestrator.verify({
      registrationNumber: 'A0-1234',
      isNumberConfirmedByUser: true,
      brand: 'Golden Penny',
      productName: 'Semovita (Fortified Wheat Flour)',
      manufacturer: 'Flour Mills of Nigeria Plc',
      isIdentityConfirmedByUser: true,
      category: 'food',
      isManuallyEntered: true,
    });

    expect(response.evidence).toBeDefined();
    expect(response.evidence.registrationResult?.status).toBe('matched');
    expect(response.verdictNumber).toBe(1);
    expect(response.mandatoryCaveat).toBe(true);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 5. Greenbook timeout does not invalidate local verified record
  // ──────────────────────────────────────────────────────────────────────────
  it('5. Greenbook timeout or failure does not invalidate local verified statutory match', async () => {
    const mockFailingGreenbook: IProductRegistrationProvider = {
      id: 'provider-nafdac-greenbook-mock-fail',
      name: 'NAFDAC Green Book Mock (Failing)',
      coverage: 'partial',
      isLiveOfficialApi: true,
      usesCuratedOfficialSources: false,
      async lookupByNumber(): Promise<RegistrationProviderResult> {
        return {
          providerId: 'provider-nafdac-greenbook-mock-fail',
          providerName: 'NAFDAC Green Book Mock (Failing)',
          status: 'unavailable',
          checkedAt: new Date().toISOString(),
          latencyMs: 4000,
          sourceCoverage: 'partial',
          errorMessage: 'Connection timed out',
        };
      },
      async searchByName(): Promise<RegistrationProviderResult> {
        return {
          providerId: 'provider-nafdac-greenbook-mock-fail',
          providerName: 'NAFDAC Green Book Mock (Failing)',
          status: 'unavailable',
          checkedAt: new Date().toISOString(),
          latencyMs: 4000,
          sourceCoverage: 'partial',
          errorMessage: 'Connection timed out',
        };
      },
    };

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [new StatutoryRegistryProvider(), mockFailingGreenbook],
    });

    const response = await orchestrator.verify({
      registrationNumber: 'A0-1234',
      isNumberConfirmedByUser: true,
      brand: 'Golden Penny',
      productName: 'Semovita (Fortified Wheat Flour)',
      manufacturer: 'Flour Mills of Nigeria Plc',
      isIdentityConfirmedByUser: true,
      category: 'food',
    });

    expect(response.evidence.registrationResult?.status).toBe('matched');
    expect(response.verdictNumber).toBe(1);
    expect(response.verdict).toBe('registry_match');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 1: Synthetic registry record cannot produce positive verdict in production
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 1: Synthetic registry record cannot produce positive verdict in production mode', () => {
    vi.stubEnv('NODE_ENV', 'production');

    const syntheticRecord: RegistryRecordEvidence = {
      registrationNumber: '04-9999',
      productName: 'Withdrawn Cold Relief Syrup',
      brand: 'ColdRelief',
      manufacturer: 'Defunct Pharma Ltd',
      category: 'medicine',
      status: 'active',
      sourceCoverage: 'partial',
      sourceId: 'src-test-synthetic',
      sourceName: 'Synthetic Test Records',
      sourceUrl: 'https://nafdac.gov.ng/test',
      retrievedAt: new Date().toISOString(),
      lastVerifiedAt: new Date().toISOString(),
      evidenceClassification: 'synthetic_test_fixture',
      isProductionEligible: false,
      fieldProvenance: {},
    };

    const input: ConfirmedPackInput = {
      registrationNumber: '04-9999',
      isNumberConfirmedByUser: true,
      brand: 'ColdRelief',
      productName: 'Withdrawn Cold Relief Syrup',
      isIdentityConfirmedByUser: true,
      category: 'medicine',
      medicineStrength: '10mg',
      isStrengthConfirmedByUser: true,
    };

    const verdict = evaluateVerdict(input, null, syntheticRecord, {
      preferConsumerVerdicts: true,
      allowAutomatedScan: true,
    });

    // In production, synthetic record fails provenance and cannot produce positive match
    expect(verdict.verdict).not.toBe('registration_verified');
    expect(verdict.verdict).not.toBe('registry_match');
    expect(verdict.verdict).toBe('could_not_verify');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 2: Unverified record (04-0411) cannot produce positive verdict in production
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 2: Unverified record (04-0411, unverified_record) cannot produce positive verdict in production mode', () => {
    vi.stubEnv('NODE_ENV', 'production');

    const unverifiedRecord: RegistryRecordEvidence = {
      registrationNumber: '04-0411',
      productName: 'Paracetamol Tablets 500mg',
      brand: 'Emzor',
      manufacturer: 'Emzor Pharmaceutical Industries Ltd',
      category: 'medicine',
      status: 'active',
      sourceCoverage: 'partial',
      sourceId: 'src-seed-curated',
      sourceName: 'Curated Registry Seed',
      sourceUrl: 'https://nafdac.gov.ng/registered-products',
      retrievedAt: new Date().toISOString(),
      lastVerifiedAt: new Date().toISOString(),
      evidenceClassification: 'unverified_record',
      isProductionEligible: false,
      fieldProvenance: {},
    };

    const input: ConfirmedPackInput = {
      registrationNumber: '04-0411',
      isNumberConfirmedByUser: true,
      brand: 'Emzor',
      productName: 'Paracetamol Tablets 500mg',
      isIdentityConfirmedByUser: true,
      category: 'medicine',
      medicineStrength: '500mg',
      isStrengthConfirmedByUser: true,
    };

    const verdict = evaluateVerdict(input, null, unverifiedRecord, {
      preferConsumerVerdicts: true,
      allowAutomatedScan: true,
    });

    expect(verdict.verdict).toBe('could_not_verify');
    expect(verdict.reasonCode).toBe(REASON_CODES.UNCONFIRMED_RECORD_INCOMPLETE);
    expect(verdict.verdict).not.toBe('registration_verified');
    expect(verdict.verdict).not.toBe('registry_match');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 3: Production-eligible mock record produces registration_verified in production
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 3: Production-eligible mock record (independently_verified_official) produces registration_verified in production mode', () => {
    vi.stubEnv('NODE_ENV', 'production');

    const validProductionRecord: RegistryRecordEvidence = {
      registrationNumber: '04-1234',
      productName: 'Amoxicillin Capsules 500mg',
      brand: 'Amoxil',
      manufacturer: 'Beecham Pharmaceuticals',
      category: 'medicine',
      status: 'active',
      sourceCoverage: 'partial',
      sourceId: 'src-official-gazette-2026',
      sourceName: 'NAFDAC Registered Human Medicines Gazette Vol. 14',
      sourceUrl: 'https://nafdac.gov.ng/gazettes/medicines-2026.pdf',
      retrievedAt: '2026-10-01T00:00:00Z',
      lastVerifiedAt: '2026-10-01T00:00:00Z',
      verifiedAt: '2026-10-01T00:00:00Z',
      verifiedBy: 'Senior Regulatory Inspector',
      evidenceClassification: 'independently_verified_official',
      isProductionEligible: true,
      fieldProvenance: {
        registrationNumber: 'Statutory Gazette Page 42',
        productName: 'Statutory Gazette Page 42',
        manufacturer: 'Statutory Gazette Page 42',
      },
    };

    const input: ConfirmedPackInput = {
      registrationNumber: '04-1234',
      isNumberConfirmedByUser: true,
      brand: 'Amoxil',
      productName: 'Amoxicillin Capsules 500mg',
      manufacturer: 'Beecham Pharmaceuticals',
      isIdentityConfirmedByUser: true,
      category: 'medicine',
      medicineStrength: '500mg',
      isStrengthConfirmedByUser: true,
    };

    const verdict = evaluateVerdict(input, null, validProductionRecord, {
      preferConsumerVerdicts: true,
      allowAutomatedScan: true,
    });

    expect(verdict.verdict).toBe('registration_verified');
    expect(verdict.reasonCode).toBe(REASON_CODES.REGISTRY_MATCH_ALL_CONDITIONS_PASSED);
    expect(verdict.mandatoryCaveat).toBe(true);
    expect(verdict.mandatoryCaveatText).toContain('A registered number can appear on a copied or counterfeit pack');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 4: Synthetic alert cannot trigger alert verdict in production
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 4: Synthetic alert fixture cannot trigger alert verdict when NODE_ENV is production', () => {
    vi.stubEnv('NODE_ENV', 'production');

    const syntheticAlert: MatchedAlertEvidence = {
      alertId: 'alert-mock-synthetic',
      alertNumber: 'TEST-RECALL-999',
      title: 'Mock Synthetic Recall Notice',
      matchedField: 'batch_number',
      matchedValue: 'BATCH-SYNTHETIC-99',
      ruleUsed: 'Mock test rule',
      officialSourceUrl: 'https://nafdac.gov.ng/public-alerts/synthetic-notice',
      evidenceClassification: 'unverified_record',
      isSyntheticFixture: true,
      isProductionEligible: false,
      retrievedAt: new Date().toISOString(),
      lastReviewDate: new Date().toISOString(),
    };

    const input: ConfirmedPackInput = {
      registrationNumber: 'A0-1234',
      isNumberConfirmedByUser: true,
      brand: 'Golden Penny',
      productName: 'Semovita (Fortified Wheat Flour)',
      manufacturer: 'Flour Mills of Nigeria Plc',
      isIdentityConfirmedByUser: true,
      category: 'food',
      batchNumber: 'BATCH-SYNTHETIC-99',
    };

    const verdict = evaluateVerdict(input, syntheticAlert, null, {
      allowAutomatedScan: true,
      preferConsumerVerdicts: true,
    });

    // In production, synthetic alert MUST be rejected
    expect(verdict.verdict).not.toBe('safety_alert');
    expect(verdict.verdict).not.toBe('alert_match');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 5: Production-eligible mock alert produces safety_alert in production
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 5: Production-eligible mock alert produces safety_alert in production mode', () => {
    vi.stubEnv('NODE_ENV', 'production');

    const productionAlert: MatchedAlertEvidence = {
      alertId: 'alert-notice-2026-088',
      alertNumber: 'Notice No. 2026/088',
      title: 'Contaminated Pediatric Syrup Public Warning',
      matchedField: 'batch_number',
      matchedValue: 'B2024-X9',
      ruleUsed: 'Exact batch number match against official recall list',
      officialSourceUrl: 'https://nafdac.gov.ng/public-alerts/contaminated-syrup-recall',
      evidenceClassification: 'independently_verified_official',
      isProductionEligible: true,
      retrievedAt: new Date().toISOString(),
      lastReviewDate: new Date().toISOString(),
      verifiedAt: new Date().toISOString(),
      verifiedBy: 'Senior Safety Inspector',
    };

    const input: ConfirmedPackInput = {
      registrationNumber: '04-1234',
      isNumberConfirmedByUser: true,
      brand: 'SafeCough',
      productName: 'Pediatric Cough Mixture 100ml',
      isIdentityConfirmedByUser: true,
      category: 'medicine',
      medicineStrength: '100ml',
      isStrengthConfirmedByUser: true,
      batchNumber: 'B2024-X9',
    };

    const verdict = evaluateVerdict(input, productionAlert, null, {
      preferConsumerVerdicts: true,
      allowAutomatedScan: true,
    });

    expect(verdict.verdict).toBe('safety_alert');
    expect(verdict.verdictNumber).toBe(2);
    expect(verdict.reasonCode).toBe(REASON_CODES.ALERT_BATCH_EXACT_MATCH);
    expect(verdict.flags).toContain('ALERT_MATCHED');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 6: Brand-only alert remains advisory in production
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 6: Brand-only alert remains advisory in production and does not trigger alert verdict', () => {
    vi.stubEnv('NODE_ENV', 'production');

    const brandOnlyAlert: MatchedAlertEvidence = {
      alertId: 'alert-notice-brand-only',
      alertNumber: 'Notice No. 2026/012',
      title: 'Alert Concerning Specific Batches of SafeCough',
      matchedField: 'brand_only',
      matchedValue: 'SafeCough',
      ruleUsed: 'Brand advisory flag',
      officialSourceUrl: 'https://nafdac.gov.ng/public-alerts/brand-warning',
      evidenceClassification: 'independently_verified_official',
      isProductionEligible: true,
      retrievedAt: new Date().toISOString(),
      lastReviewDate: new Date().toISOString(),
      verifiedAt: new Date().toISOString(),
      verifiedBy: 'Regulatory Reviewer',
    };

    const input: ConfirmedPackInput = {
      registrationNumber: '04-1234',
      isNumberConfirmedByUser: true,
      brand: 'SafeCough',
      productName: 'SafeCough Throat Lozenges',
      isIdentityConfirmedByUser: true,
      category: 'medicine',
      medicineStrength: '10mg',
      isStrengthConfirmedByUser: true,
      batchNumber: 'UNAFFECTED-BATCH-888',
    };

    const verdict = evaluateVerdict(input, brandOnlyAlert, null, {
      preferConsumerVerdicts: true,
      allowAutomatedScan: true,
    });

    // Brand-only alert must NOT produce safety_alert or alert_match
    expect(verdict.verdict).not.toBe('safety_alert');
    expect(verdict.verdict).not.toBe('alert_match');
    expect(verdict.flags).toContain('ALERT_ON_BRAND');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 7: TEST- mock PIN cannot authenticate in production
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 7: TEST- mock PINs are blocked and rejected in production mode', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const provider = new NafdacMasAuthenticationProvider();

    const result = await provider.authenticate({
      authenticationCode: 'TEST-SPROXIL-PASS-1234',
      brand: 'Lonart',
      category: 'medicine',
    });

    expect(result.status).toBe('invalid_code');
    expect(result.status).not.toBe('authenticated');
    expect(result.codeSubmitted).toBe('[REDACTED]');
    expect(result.message).toContain('Test codes are not recognized in production');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 8: Unknown MAS provider returns provider_unknown with shortcode === undefined
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 8: Unknown MAS provider returns provider_unknown with shortcode === undefined and pack inspection guidance', async () => {
    const provider = new NafdacMasAuthenticationProvider();

    const result = await provider.authenticate({
      authenticationCode: '883920194829',
      brand: 'CompletelyUnregisteredBrand123',
      category: 'medicine',
    });

    expect(result.status).toBe('provider_unknown');
    expect(result.shortcode).toBeUndefined();
    expect(result.notice).toBeDefined();
    expect(result.notice?.providerId).toBe('unknown');
    expect(result.notice?.shortcode).toBeUndefined();
    expect(result.notice?.instructions).toContain('Inspect the scratch sticker on the pack');
    expect(result.notice?.isAutomatedAuth).toBe(false);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 9: Manual SMS guidance never creates authenticated status
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 9: Manual SMS guidance never creates authenticated status and provides carrier instructions', async () => {
    const provider = new NafdacMasAuthenticationProvider();

    const result = await provider.authenticate({
      authenticationCode: '883920194829',
      category: 'medicine',
      packText: 'Scratch and SMS PIN to 38353 for Sproxil verification',
    });

    expect(result.status).toBe('unsupported_provider');
    expect(result.status).not.toBe('authenticated');
    expect(result.shortcode).toBe('38353');
    expect(result.notice).toBeDefined();
    expect(result.notice?.shortcode).toBe('38353');
    expect(result.notice?.isAutomatedAuth).toBe(false);
    expect(result.notice?.disclaimer).toContain('TrueLabel provides packaging guidance and does not automatically transmit scratch PINs');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 10: Database timeout produces service_unavailable with timeout reason code
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 10: Distinguishes database timeout from negative record match and uses honest timeout wording', () => {
    const input: ConfirmedPackInput = {
      registrationNumber: 'A0-1234',
      isNumberConfirmedByUser: true,
      brand: 'Golden Penny',
      productName: 'Semovita (Fortified Wheat Flour)',
      isIdentityConfirmedByUser: true,
      category: 'food',
    };

    // Case A: Service timed out / unavailable
    const timeoutVerdict = evaluateVerdict(input, null, null, {
      lookupFailedOrTimedOut: true,
      preferConsumerVerdicts: true,
    });
    expect(timeoutVerdict.verdict).toBe('service_unavailable');
    expect(timeoutVerdict.reasonCode).toBe(REASON_CODES.UNCONFIRMED_LOOKUP_FAILED_TIMEOUT);
    expect(timeoutVerdict.explanation).toContain('The statutory database lookup service timed out or could not be reached');
    expect(timeoutVerdict.explanation).not.toContain('Official verification servers could not be reached');

    // Case B: Clean negative lookup in partial database
    const notFoundVerdict = evaluateVerdict(input, null, null, {
      lookupFailedOrTimedOut: false,
      preferConsumerVerdicts: true,
    });
    expect(notFoundVerdict.verdict).toBe('could_not_verify');
    expect(notFoundVerdict.reasonCode).toBe(REASON_CODES.UNCONFIRMED_NO_RECORD_FOUND_PARTIAL_SOURCE);
    expect(notFoundVerdict.reasonCode).not.toBe(timeoutVerdict.reasonCode);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 11 (Scenario A): Name-only search where official record is found
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 11 (Scenario A): Name-only search finding record returns could_not_verify with critical field missing', async () => {
    const orchestrator = new VerificationOrchestrator();
    const response = await orchestrator.verify(
      {
        productName: 'Semovita (Fortified Wheat Flour)',
        brand: 'Golden Penny',
        category: 'food',
        isIdentityConfirmedByUser: true,
        isNameSearch: true,
      },
      {
        allowAutomatedScan: true,
        preferConsumerVerdicts: true,
      }
    );

    // Official reference record is attached informationally
    expect(response.evidence.registrationResult?.status).toBe('matched');
    expect(response.registryRecord).toBeDefined();
    expect(response.registryRecord?.registrationNumber).toBe('01-0812');

    // Verdict must be could_not_verify (Verdict 4), NOT registration_verified
    expect(response.verdict).toBe('could_not_verify');
    expect(response.verdictNumber).toBe(4);
    expect(response.reasonCode).toBe(REASON_CODES.UNCONFIRMED_CRITICAL_FIELD_MISSING);
    expect(response.mandatoryCaveat).toBe(false);
    expect(response.gateChecks?.numberConfirmed).toBe(false);
    expect(response.summary).toContain('no registration number from your packaging was provided');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 12 (Scenario B): Exact submitted number matches record
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 12 (Scenario B): Exact submitted number matching record returns registration_verified', async () => {
    const orchestrator = new VerificationOrchestrator();
    const response = await orchestrator.verify(
      {
        registrationNumber: '01-0812',
        productName: 'Semovita (Fortified Wheat Flour)',
        brand: 'Golden Penny',
        manufacturer: 'Flour Mills of Nigeria Plc',
        category: 'food',
        isNumberConfirmedByUser: true,
        isIdentityConfirmedByUser: true,
      },
      {
        allowAutomatedScan: true,
        preferConsumerVerdicts: true,
      }
    );

    expect(response.verdict).toBe('registration_verified');
    expect(response.verdictNumber).toBe(1);
    expect(response.reasonCode).toBe(REASON_CODES.REGISTRY_MATCH_ALL_CONDITIONS_PASSED);
    expect(response.mandatoryCaveat).toBe(true);
    expect(response.gateChecks?.numberConfirmed).toBe(true);
    expect(response.gateChecks?.registrationNumberMatches).toBe(true);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 13 (Scenario C): Incorrect pack number against found record
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 13 (Scenario C): Incorrect pack registration number against found record produces discrepancy', async () => {
    const orchestrator = new VerificationOrchestrator();
    const response = await orchestrator.verify(
      {
        registrationNumber: '04-9999', // Incorrect number on physical pack
        productName: 'Semovita (Fortified Wheat Flour)',
        brand: 'Golden Penny',
        category: 'food',
        isNumberConfirmedByUser: true,
        isIdentityConfirmedByUser: true,
        isNameSearch: true,
      },
      {
        allowAutomatedScan: true,
        preferConsumerVerdicts: true,
      }
    );

    expect(response.verdict).toBe('suspicious_discrepancy');
    expect(response.verdictNumber).toBe(3);
    expect(response.discrepancies.length).toBeGreaterThan(0);
    expect(response.discrepancies[0]).toContain('Registration number mismatch');
    expect(response.summary).toContain('does not match the official registration number');
    expect(response.mandatoryCaveat).toBe(false);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 14 (Scenario D): Missing number + brand match only
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 14 (Scenario D): Missing number with brand match only never produces positive match', async () => {
    const orchestrator = new VerificationOrchestrator();
    const response = await orchestrator.verify(
      {
        brand: 'Golden Penny',
        productName: 'Unknown Product Variant',
        category: 'food',
        isIdentityConfirmedByUser: true,
        isNameSearch: true,
      },
      {
        allowAutomatedScan: true,
        preferConsumerVerdicts: true,
      }
    );

    expect(response.verdict).not.toBe('registration_verified');
    expect(response.verdict).not.toBe('registry_match');
    expect(response.verdict).toBe('could_not_verify');
    expect(response.mandatoryCaveat).toBe(false);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 15: MAS brand heuristic removal
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 15: Brand name alone without packaging text or user hint yields provider_unknown', async () => {
    const provider = new NafdacMasAuthenticationProvider();
    const result = await provider.authenticate({
      authenticationCode: '998877665544',
      brand: 'Lonart',
      productName: 'Lonart DS',
      category: 'medicine',
    });

    expect(result.status).toBe('provider_unknown');
    expect(result.shortcode).toBeUndefined();
    expect(result.notice?.providerId).toBe('unknown');
    expect(result.notice?.shortcode).toBeUndefined();
    expect(result.notice?.selectionSource).toBe('unresolved');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 16: MAS user selection respected and marked consumer_selected
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 16: User selection is respected and marked as consumer_selected, not overridden by brand', async () => {
    const provider = new NafdacMasAuthenticationProvider();
    const result = await provider.authenticate({
      authenticationCode: '998877665544',
      brand: 'Lonart',
      category: 'medicine',
      providerHint: 'mpedigree',
    });

    expect(result.status).toBe('unsupported_provider');
    expect(result.shortcode).toBe('1393');
    expect(result.notice?.providerId).toBe('mpedigree');
    expect(result.notice?.shortcode).toBe('1393');
    expect(result.notice?.selectionSource).toBe('consumer_selected');
    expect(result.notice?.instructions).toContain('Provider was selected manually');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 17: MAS conflict between packaging text and user selection
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 17: Conflict between packaging text and user selection produces provider_unknown and unresolved notice', async () => {
    const provider = new NafdacMasAuthenticationProvider();
    const result = await provider.authenticate({
      authenticationCode: '998877665544',
      category: 'medicine',
      packText: 'Verify via Sproxil 38353',
      providerHint: 'kezzler',
    });

    expect(result.status).toBe('provider_unknown');
    expect(result.shortcode).toBeUndefined();
    expect(result.message).toContain('Packaging text indicates Sproxil');
    expect(result.authenticatingEntity).toContain('Conflicting Provider Evidence');
    expect(result.notice?.selectionSource).toBe('unresolved');
    expect(result.notice?.shortcode).toBeUndefined();
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 18: Greenbook provider classification and unconfigured behavior
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 18: Greenbook provider reports isLiveOfficialApi === false and status: unavailable when unconfigured', async () => {
    const { NafdacGreenbookProvider } = await import('../nafdac-greenbook-provider');
    const greenbook = new NafdacGreenbookProvider();

    expect(greenbook.isLiveOfficialApi).toBe(false);
    expect(greenbook.coverage).toBe('partial');

    const result = await greenbook.lookupByNumber('04-1234', 'medicine');
    expect(result.status).toBe('unavailable');
    expect(result.errorMessage).toContain('Official Green Book machine-readable API access is not configured');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 19: GS1 Barcode fields preservation
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 19: GS1 DataMatrix parser preserves GTIN, batch, expiry, and serial', async () => {
    const { parseGs1DataMatrix, Gs1TraceabilityProvider } = await import('../gs1-traceability-provider');
    const parsed = parseGs1DataMatrix('(01)06151100000002(17)261130(10)B2024X(21)SN12345678');

    expect(parsed.gtin).toBe('06151100000002');
    expect(parsed.batchNumber).toBe('B2024X');
    expect(parsed.expiryDate).toBe('2026-11-30');
    expect(parsed.serialNumber).toBe('SN12345678');

    const provider = new Gs1TraceabilityProvider();
    const traceResult = await provider.resolveTraceability({
      rawBarcode: '(01)06151100000002(17)261130(10)B2024X(21)SN12345678',
    });

    expect(traceResult.status).toBe('structure_valid');
    expect(traceResult.parsedData?.gtin).toBe('06151100000002');
    expect(traceResult.parsedData?.batchNumber).toBe('B2024X');
    expect(traceResult.parsedData?.expiryDate).toBe('2026-11-30');
    expect(traceResult.parsedData?.serialNumber).toBe('SN12345678');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 20: StatutoryRegistryProvider.searchByName excludes fixtures in production
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 20: StatutoryRegistryProvider.searchByName does not return curated/synthetic fixtures in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DATABASE_URL', '');

    const provider = new StatutoryRegistryProvider();
    const result = await provider.searchByName({
      productName: 'Semovita',
      brand: 'Golden Penny',
      category: 'food',
    });

    expect(result.status).toBe('unavailable');
    expect(result.record).toBeUndefined();
  });

  // ──────────────────────────────────────────────────────────────────────────
  // SCENARIO 21: parsePackText preserves printedDirections and does not invent defaults
  // ──────────────────────────────────────────────────────────────────────────
  it('Scenario 21: parsePackText does not invent fake product/registration defaults on blank or unrecognized text', async () => {
    const { parsePackText } = await import('@/lib/ocr/pack-parser');
    const unreadable = parsePackText('');
    expect(unreadable.registrationNumber).toBe('');
    expect(unreadable.brandName).toBe('');
    expect(unreadable.productName).toBe('');

    const medJson = parsePackText(
      JSON.stringify({
        brandName: 'TestMed',
        productName: 'TestMed Syrup',
        registrationNumber: '04-7777',
        printedDirections: 'Take 5ml every 8 hours',
        confidenceScore: 0.55,
        category: 'medicine',
      })
    );
    expect(medJson.printedDirections).toBe('Take 5ml every 8 hours');
    expect(medJson.confidenceScore).toBe(0.55);
  });
});
