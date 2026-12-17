import { describe, it, expect } from 'vitest';
import {
  calculateGtinCheckDigit,
  validateGtin,
  parseGs1DataMatrix,
  Gs1TraceabilityProvider,
} from '../gs1-traceability-provider';
import { NafdacMasAuthenticationProvider } from '../mas-authentication-provider';
import { StatutoryRegistryProvider } from '../statutory-registry-provider';
import { NafdacSafetyAlertProvider } from '../safety-alert-provider';
import { VerificationOrchestrator } from '../verification-orchestrator';

describe('GS1 Traceability & DataMatrix Provider', () => {
  it('calculates GS1 Modulo-10 check digit accurately', () => {
    // Standard GTIN test vectors
    // 0615110000000 -> check digit 2 (06151100000002)
    const check1 = calculateGtinCheckDigit('0615110000000');
    expect(check1).toBe(2);

    // 012345678901 -> check digit 2
    const check2 = calculateGtinCheckDigit('012345678901');
    expect(check2).toBe(2);
  });

  it('validates GTIN length and check digit', () => {
    // Valid 14-digit GTIN with correct check digit 2
    const valid = validateGtin('06151100000002');
    expect(valid.isValid).toBe(true);
    expect(valid.normalized).toBe('06151100000002');

    // Invalid check digit
    const invalidCheck = validateGtin('06151100000009');
    expect(invalidCheck.isValid).toBe(false);
    expect(invalidCheck.error).toContain('Invalid GTIN check digit');

    // Invalid length
    const invalidLen = validateGtin('12345');
    expect(invalidLen.isValid).toBe(false);
    expect(invalidLen.error).toContain('Invalid GTIN length');
  });

  it('parses bracketed GS1 Application Identifiers from DataMatrix', () => {
    const rawBarcode = '(01)06151100000002(17)261130(10)B2024X(21)SN12345678';
    const parsed = parseGs1DataMatrix(rawBarcode);

    expect(parsed.gtin).toBe('06151100000002');
    expect(parsed.expiryDate).toBe('2026-11-30');
    expect(parsed.batchNumber).toBe('B2024X');
    expect(parsed.serialNumber).toBe('SN12345678');
  });

  it('resolves traceability status for valid GS1 data', async () => {
    const provider = new Gs1TraceabilityProvider();
    const result = await provider.resolveTraceability({
      rawBarcode: '(01)06151100000002(17)261130(10)B2024X(21)SN12345678',
    });

    expect(result.status).toBe('structure_valid');
    expect(result.parsedData?.gtin).toBe('06151100000002');
    expect(result.parsedData?.batchNumber).toBe('B2024X');
    expect(result.parsedData?.serialNumber).toBe('SN12345678');
    expect(result.brandOwner).toBeUndefined();
  });
});

describe('NAFDAC MAS Authentication Provider', () => {
  it('identifies provider shortcode from brand or hint', async () => {
    const provider = new NafdacMasAuthenticationProvider();

    // Sproxil hint
    const spxResult = await provider.authenticate({
      authenticationCode: '123456789012',
      category: 'medicine',
      providerHint: 'sproxil',
    });
    expect(spxResult.providerName).toContain('Sproxil');
    expect(spxResult.message).toContain('38353');

    // mPedigree hint
    const mpedResult = await provider.authenticate({
      authenticationCode: '987654321098',
      category: 'medicine',
      providerHint: 'mpedigree',
    });
    expect(mpedResult.providerName).toContain('mPedigree');
    expect(mpedResult.message).toContain('1393');
  });

  it('authenticates valid mock test scratch codes', async () => {
    const provider = new NafdacMasAuthenticationProvider();
    const result = await provider.authenticate({
      authenticationCode: 'TEST-SPROXIL-PASS-1234',
      brand: 'Emzor',
    });

    expect(result.status).toBe('authenticated');
    expect(result.message).toContain('Genuine pack security seal confirmed');
  });

  it('detects previously used or compromised scratch codes', async () => {
    const provider = new NafdacMasAuthenticationProvider();
    const result = await provider.authenticate({
      authenticationCode: 'TEST-CODE-STOLEN-9988',
      brand: 'Emzor',
    });

    expect(result.status).toBe('already_verified');
    expect(result.message).toContain('previously verified');
  });
});

describe('Statutory Registry Provider', () => {
  it('looks up product by registration number', async () => {
    const provider = new StatutoryRegistryProvider();
    const result = await provider.lookupByNumber('04-0411', 'medicine');

    expect(result.status).toBe('matched');
    expect(result.record?.registrationNumber).toBe('04-0411');
    expect(result.record?.productName).toContain('Paracetamol');
  });

  it('searches products by name and manufacturer without NAFDAC number', async () => {
    const provider = new StatutoryRegistryProvider();
    const result = await provider.searchByName({
      productName: 'Semovita',
      category: 'food',
    });

    expect(result.status).toBe('matched');
    expect(result.record?.brand).toBe('Golden Penny');
    expect(['01-0812', 'A0-1234']).toContain(result.record?.registrationNumber);
  });

  it('returns not_found for unrecorded products in partial dataset', async () => {
    const provider = new StatutoryRegistryProvider();
    const result = await provider.searchByName({
      productName: 'Completely Nonexistent Formulation XYZ',
      category: 'medicine',
    });

    expect(result.status).toBe('not_found');
    expect(result.sourceCoverage).toBe('partial');
  });
});

describe('Safety Alert Provider', () => {
  it('finds public recall alert by batch number', async () => {
    const provider = new NafdacSafetyAlertProvider();
    const result = await provider.findAlerts({
      batchNumber: 'B2024-X9',
      productName: 'Contaminated Cough Syrup 100ml',
    });

    expect(result.status).toBe('alert_found');
    expect(result.matchedAlert?.alertNumber).toContain('Notice No. 2026/088');
    expect(result.matchedAlert?.matchedField).toBe('batch_number');
  });

  it('finds public recall alert by affected pack name', async () => {
    const provider = new NafdacSafetyAlertProvider();
    const result = await provider.findAlerts({
      productName: 'Toxic Cough Mixture 100ml',
    });

    expect(result.status).toBe('alert_found');
    expect(result.matchedAlert?.matchedField).toBe('affected_pack_name');
  });

  it('flags brand-only advisory without triggering a false alert verdict', async () => {
    const provider = new NafdacSafetyAlertProvider();
    const result = await provider.findAlerts({
      brand: 'SafeCough',
      productName: 'Normal Unaffected Cough Lozenges',
    });

    expect(result.status).toBe('brand_advisory_only');
    expect(result.brandAdvisoryAlerts).toBeDefined();
    expect(result.brandAdvisoryAlerts?.length).toBeGreaterThan(0);
  });
});

describe('Verification Orchestrator (Multi-Provider Aggregator)', () => {
  it('orchestrates registration, alert, and traceability queries in parallel', async () => {
    const orchestrator = new VerificationOrchestrator();
    const evidence = await orchestrator.gatherEvidence({
      registrationNumber: 'A0-1234',
      productName: 'Semovita (Fortified Wheat Flour)',
      brand: 'Golden Penny',
      batchNumber: 'BATCH-2026-OK',
      category: 'food',
      barcodeData: '(01)06151100000002(17)261130(10)BATCH-2026-OK(21)SN9911',
    });

    expect(evidence.registrationResult?.status).toBe('matched');
    expect(evidence.alertResult?.status).toBe('unavailable');
    expect(evidence.alertResult?.errorMessage).toContain('older than 14 days');
    expect(evidence.traceabilityResult?.status).toBe('structure_valid');
  });

  it('correctly sets brand advisory when brand has an active warning', async () => {
    const orchestrator = new VerificationOrchestrator();
    const evidence = await orchestrator.gatherEvidence({
      registrationNumber: '04-0411',
      productName: 'Paracetamol Tablets 500mg',
      brand: 'Emzor',
      batchNumber: 'EMZ-REGULAR',
      category: 'medicine',
    });

    expect(evidence.registrationResult?.status).toBe('matched');
    expect(evidence.alertResult?.status).toBe('brand_advisory_only');
  });

  it('returns could_not_verify when searching by name without pack registration number', async () => {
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

    // Official database record is matched informationally
    expect(response.evidence.registrationResult?.status).toBe('matched');
    expect(response.registryRecord).toBeDefined();
    // But verdict is never registration_verified without physical pack number comparison
    expect(response.verdict).toBe('could_not_verify');
    expect(response.reasonCode).toBe('UNCONFIRMED_CRITICAL_FIELD_MISSING');
    expect(response.gateChecks?.numberConfirmed).toBe(false);
    expect(response.mandatoryCaveat).toBe(false);
  });
});
