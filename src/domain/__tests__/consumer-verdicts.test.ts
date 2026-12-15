import { describe, it, expect } from 'vitest';
import { evaluateVerdict } from '../verdict-engine';
import { ConfirmedPackInput, RegistryRecordEvidence, MatchedAlertEvidence } from '../types';

describe('6 Evidence-Based Consumer Verdicts & Plain-Language Copy', () => {
  const baseInput: ConfirmedPackInput = {
    registrationNumber: 'A0-1234',
    isNumberConfirmedByUser: true,
    brand: 'Golden Penny',
    productName: 'Semovita (Fortified Wheat Flour)',
    manufacturer: 'Flour Mills of Nigeria Plc',
    isIdentityConfirmedByUser: true,
    category: 'food',
  };

  const baseRecord: RegistryRecordEvidence = {
    registrationNumber: 'A0-1234',
    productName: 'Semovita (Fortified Wheat Flour)',
    brand: 'Golden Penny',
    manufacturer: 'Flour Mills of Nigeria Plc',
    category: 'food',
    status: 'active',
    sourceCoverage: 'partial',
    sourceId: 'src-food-gazette-2026',
    sourceName: 'NAFDAC Registered Food Products Gazette',
    sourceUrl: 'https://nafdac.gov.ng/food-registry',
    evidenceClassification: 'independently_verified_official',
    isProductionEligible: true,
    retrievedAt: '2026-10-15T00:00:00Z',
    lastVerifiedAt: '2026-10-15T00:00:00Z',
    verifiedAt: '2026-10-15T00:00:00Z',
    verifiedBy: 'Senior Regulatory Officer',
    fieldProvenance: {
      registrationNumber: 'Official NAFDAC Food Gazette',
    },
  };

  // 1. Verdict 1: authentication_confirmed
  it('returns authentication_confirmed when unique pack scratch PIN is verified', () => {
    const result = evaluateVerdict(
      baseInput,
      null,
      baseRecord,
      {
        authenticationResult: {
          providerId: 'provider-nafdac-mas',
          providerName: 'NAFDAC Mobile Authentication Service (Sproxil)',
          status: 'authenticated',
          codeSubmitted: 'TEST-SPX-AUTH-123',
          message: 'Security scratch PIN verified by provider. Genuine pack security seal confirmed.',
          checkedAt: new Date().toISOString(),
          latencyMs: 120,
        },
        preferConsumerVerdicts: true,
      }
    );

    expect(result.verdict).toBe('authentication_confirmed');
    expect(result.displayLabel).toBe('Authentication confirmed');
    expect(result.summary).toContain('unique packaging security code was verified');
  });

  // 2. Verdict 2: safety_alert
  it('returns safety_alert when pack matches official NAFDAC recall', () => {
    const alert: MatchedAlertEvidence = {
      alertId: 'alert-recall-001',
      alertNumber: 'Notice No. 2026/088',
      title: 'Contaminated Product Warning',
      matchedField: 'batch_number',
      matchedValue: 'B2024-X9',
      ruleUsed: 'Exact batch number match against official recall list',
      officialSourceUrl: 'https://nafdac.gov.ng/public-alerts',
      evidenceClassification: 'independently_verified_official',
      isProductionEligible: true,
      retrievedAt: new Date().toISOString(),
      lastReviewDate: new Date().toISOString(),
    };

    const result = evaluateVerdict(
      { ...baseInput, batchNumber: 'B2024-X9' },
      alert,
      baseRecord,
      { preferConsumerVerdicts: true }
    );

    expect(result.verdict).toBe('safety_alert');
    expect(result.displayLabel).toBe('Matches a NAFDAC safety alert');
    expect(result.summary).toContain('recall notice');
    expect(result.summary).toContain('Do not consume or distribute');
  });

  // 3. Verdict 3: suspicious_discrepancy
  it('returns suspicious_discrepancy when registration belongs to a different product', () => {
    const conflictingRecord: RegistryRecordEvidence = {
      ...baseRecord,
      brand: 'Dangote',
      productName: 'Refined Granulated Sugar',
      manufacturer: 'Dangote Sugar Refinery Plc',
    };

    const result = evaluateVerdict(
      baseInput,
      null,
      conflictingRecord,
      { preferConsumerVerdicts: true }
    );

    expect(result.verdict).toBe('suspicious_discrepancy');
    expect(result.displayLabel).toBe('Registration discrepancy detected');
    expect(result.summary).toContain('registered to a different product');
  });

  // 4. Verdict 4: service_unavailable
  it('returns service_unavailable when database/provider query times out', () => {
    const result = evaluateVerdict(
      baseInput,
      null,
      null,
      {
        lookupFailedOrTimedOut: true,
        preferConsumerVerdicts: true,
      }
    );

    expect(result.verdict).toBe('service_unavailable');
    expect(result.displayLabel).toBe('Verification service temporarily unavailable');
    expect(result.summary).toContain('The statutory database lookup service timed out or could not be reached');
  });

  // 5. Verdict 5: could_not_verify
  it('returns could_not_verify for unrecorded product without claiming product is fake', () => {
    const result = evaluateVerdict(
      {
        ...baseInput,
        registrationNumber: '04-9999',
      },
      null,
      null,
      {
        allowAutomatedScan: true,
        preferConsumerVerdicts: true,
      }
    );

    expect(result.verdict).toBe('could_not_verify');
    expect(result.displayLabel).toBe('Could not verify from available records');
    expect(result.summary).toContain("We do not have a matching record for number 04-9999 in TrueLabel's reference list yet");
    expect(result.summary).toContain("That does not mean the pack is unregistered");
  });

  // 6. Verdict 6: registration_verified
  it('returns registration_verified with mandatory copied-pack caveat when record matches', () => {
    const result = evaluateVerdict(
      baseInput,
      null,
      baseRecord,
      { preferConsumerVerdicts: true }
    );

    expect(result.verdict).toBe('registration_verified');
    expect(result.displayLabel).toBe('Official registration record matches');
    expect(result.mandatoryCaveat).toBe(true);
    expect(result.mandatoryCaveatText).toContain('A registered number can appear on a copied or counterfeit pack');
  });

  // 7. Purge Technical Developer Jargon from Consumer Output
  it('does NOT contain developer jargon in consumer verdicts or explanations', () => {
    const testResults = [
      evaluateVerdict(baseInput, null, baseRecord, { preferConsumerVerdicts: true }),
      evaluateVerdict({ ...baseInput, registrationNumber: '99-9999' }, null, null, {
        allowAutomatedScan: true,
        preferConsumerVerdicts: true,
      }),
      evaluateVerdict(baseInput, null, null, {
        lookupFailedOrTimedOut: true,
        preferConsumerVerdicts: true,
      }),
    ];

    const forbiddenPhrases = [
      'curated statutory reference dataset',
      'evidence classification',
      'production eligible',
      'verified by reviewer',
      'registry repository',
    ];

    for (const res of testResults) {
      for (const phrase of forbiddenPhrases) {
        expect(res.explanation.toLowerCase()).not.toContain(phrase.toLowerCase());
        expect(res.summary.toLowerCase()).not.toContain(phrase.toLowerCase());
      }
    }
  });
});
