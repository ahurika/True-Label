import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NafdacGreenbookProvider } from '../nafdac-greenbook-provider';
import { NafdacIRIMSAdapter } from '../nafdac-irims-provider';
import { ManufacturerVerificationAdapter } from '../manufacturer-verification-provider';
import { VerificationOrchestrator } from '../verification-orchestrator';
import { NafdacSafetyAlertProvider } from '../safety-alert-provider';
import {
  assertSafeExternalUrl,
  checkClientRateLimit,
  clearVerificationCacheForTests,
  getCachedVerification,
  setCachedVerification,
} from '@/lib/server/verification-cache';
import { NafdacMasAuthenticationProvider } from '../mas-authentication-provider';
import {
  IProductRegistrationProvider,
  ISafetyAlertProvider,
  NAFDAC_LIVE_LOOKUP,
  RegistrationProviderResult,
  VerifiedProductRecord,
} from '../types';

function makeNoAlertProvider(): ISafetyAlertProvider {
  return {
    id: 'provider-alerts-mock',
    name: 'Mock Alert Provider',
    findAlerts: vi.fn(async () => ({
      providerId: 'provider-alerts-mock',
      providerName: 'Mock Alert Provider',
      status: 'no_alert' as const,
      alertsCheckedCount: 5,
      totalAlertsIndexed: 5,
      indexFreshnessDate: new Date().toISOString(),
      checkedAt: new Date().toISOString(),
      latencyMs: 5,
    })),
  };
}

function makeEmzorRecord(overrides: Partial<VerifiedProductRecord> = {}): VerifiedProductRecord {
  const nowIso = new Date().toISOString();
  return {
    registrationNumber: '04-0411',
    productName: 'EMZOR PARACETAMOL',
    brand: 'Emzor',
    applicant: 'Emzor Pharmaceutical Industries Limited',
    manufacturer: 'Emzor Pharmaceutical Industries Limited',
    category: 'medicine',
    status: 'active',
    registeredUntil: '2028-03-27',
    isExpired: false,
    dosageForm: 'Tablet',
    activeIngredients: 'Paracetamol',
    strength: '500 mg',
    sourceId: 'src-statutory-fixture',
    sourceName: 'Audited Statutory Reference Fixture',
    sourceUrl: 'https://greenbook.nafdac.gov.ng/products/details/5863',
    retrievedAt: nowIso,
    verifiedAt: nowIso,
    verifiedBy: 'auditor-fixture-ref',
    evidenceClassification: 'independently_verified_official',
    isOfficialSource: true,
    fieldProvenance: {
      registrationNumber: '04-0411',
      productName: 'EMZOR PARACETAMOL',
      manufacturer: 'Emzor Pharmaceutical Industries Limited',
      approvalDate: '2023-03-28',
    },
    ...overrides,
  };
}

function makeStubRegProvider(
  id: string,
  name: string,
  handler: (regNo?: string) => Promise<RegistrationProviderResult>
): IProductRegistrationProvider {
  return {
    id,
    name,
    coverage: 'partial',
    isLiveOfficialApi: false,
    usesCuratedOfficialSources: true,
    lookupByNumber: vi.fn(async (regNo: string) => handler(regNo)),
    searchByName: vi.fn(async () => handler(undefined)),
  };
}

describe('Offline Provider Verification & Orchestrator Architecture (16 Scenarios)', () => {
  beforeEach(() => {
    clearVerificationCacheForTests();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('1. Live Green Book adapter stays strictly disabled behind NAFDAC_LIVE_LOOKUP = false', async () => {
    expect(NAFDAC_LIVE_LOOKUP).toBe(false);
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    const greenbook = new NafdacGreenbookProvider({ fetcher, enableInTest: true });
    const res = await greenbook.lookupByNumber('04-0411', 'medicine');

    expect(res.status).toBe('unavailable');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('2. Live iRIMS adapter stays strictly disabled behind NAFDAC_LIVE_LOOKUP = false', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    const irims = new NafdacIRIMSAdapter({ fetcher, enableInTest: true });

    const nrnRes = await irims.lookupByNumber('04-1234', 'medicine');
    const nameRes = await irims.searchByName({ productName: 'Medik 55' });

    expect(nrnRes.status).toBe('unavailable');
    expect(nameRes.status).toBe('unavailable');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('3. Product not found returns NOT_FOUND cleanly without claiming counterfeit', async () => {
    const notFoundProvider = makeStubRegProvider('provider-stub-1', 'Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Stub Registry',
      status: 'not_found',
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [notFoundProvider],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '09-8888',
        isNumberConfirmedByUser: true,
        brand: 'Unknown Brand',
        productName: 'Unknown Tablet',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.registrationStatus).toBe('NOT_FOUND');
    expect(out.structured.authenticityStatus).toBe('AUTHENTICITY_UNCONFIRMED');
    expect(out.verdict).toBe('could_not_verify');
  });

  it('4. Registration number mismatch triggers REGISTRATION_MISMATCH / discrepancy', async () => {
    const provider = makeStubRegProvider('provider-stub-1', 'Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Stub Registry',
      status: 'matched',
      record: makeEmzorRecord(),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [provider],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-9999',
        isNumberConfirmedByUser: true,
        brand: 'Emzor',
        productName: 'Emzor Paracetamol',
        manufacturer: 'Emzor Pharmaceutical Industries Limited',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        isNameSearch: true,
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.registrationStatus).toBe('REGISTRATION_MISMATCH');
    expect(out.structured.authenticityStatus).toBe('SUSPICIOUS');
    expect(out.verdict).toBe('suspicious_discrepancy');
  });

  it('5. Manufacturer mismatch flags discrepancy and SUSPICIOUS status', async () => {
    const provider = makeStubRegProvider('provider-stub-1', 'Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Stub Registry',
      status: 'matched',
      record: makeEmzorRecord(),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [provider],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: 'Emzor',
        productName: 'Emzor Paracetamol',
        manufacturer: 'Unrelated Mystery Pharma Ltd',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.registrationStatus).toBe('REGISTRATION_MISMATCH');
    expect(
      out.structured.consistencyChecks.some(
        (c) => c.field === 'manufacturer_or_applicant' && c.status === 'mismatch'
      )
    ).toBe(true);
    expect(out.verdict).toBe('suspicious_discrepancy');
  });

  it('6. Product name mismatch + strength conflict detected cleanly', async () => {
    const provider = makeStubRegProvider('provider-stub-1', 'Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Stub Registry',
      status: 'matched',
      record: makeEmzorRecord(),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [provider],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: 'OtherBrand',
        productName: 'Vitamin C Drops',
        manufacturer: 'Emzor Pharmaceutical Industries Limited',
        medicineStrength: '100 mg',
        isStrengthConfirmedByUser: true,
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.registrationStatus).toBe('REGISTRATION_MISMATCH');
    expect(
      out.structured.consistencyChecks.some((c) => c.field === 'product_name' && c.status === 'mismatch')
    ).toBe(true);
    expect(
      out.structured.consistencyChecks.some((c) => c.field === 'strength' && c.status === 'mismatch')
    ).toBe(true);
  });

  it('7. Source timeout yields SOURCE_UNAVAILABLE (never NOT_FOUND or false negative)', async () => {
    const unavailableProvider = makeStubRegProvider('provider-stub-1', 'Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Stub Registry',
      status: 'unavailable',
      checkedAt: new Date().toISOString(),
      latencyMs: 5000,
      sourceCoverage: 'partial',
      errorMessage: 'Request timed out',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [unavailableProvider],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        productName: 'Emzor Paracetamol',
        category: 'medicine',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.evidence.registrationResult?.status).toBe('unavailable');
    expect(out.structured.registrationStatus).toBe('SOURCE_UNAVAILABLE');
    expect(out.verdict).toBe('service_unavailable');
  });

  it('8. Secondary unavailable provider does not override valid primary match', async () => {
    const primary = makeStubRegProvider('provider-stub-1', 'Primary Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Primary Stub Registry',
      status: 'matched',
      record: makeEmzorRecord(),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));
    const secondary = makeStubRegProvider('provider-stub-2', 'Secondary Unavailable', async () => ({
      providerId: 'provider-stub-2',
      providerName: 'Secondary Unavailable',
      status: 'unavailable',
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [primary, secondary],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: 'Emzor',
        productName: 'Emzor Paracetamol',
        manufacturer: 'Emzor Pharmaceutical Industries Limited',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.registrationStatus).toBe('REGISTERED');
    expect(out.structured.authenticityStatus).toBe('AUTHENTICITY_UNCONFIRMED');
  });

  it('9. Safety alert provider never calls external NAFDAC WordPress API when NAFDAC_LIVE_LOOKUP is false', async () => {
    const fetcher = vi.fn(async () => new Response('[]', { status: 200 })) as unknown as typeof fetch;
    const alerts = new NafdacSafetyAlertProvider({ fetcher, enableLiveAlerts: true });
    await alerts.findAlerts({ batchNumber: 'BATCH-CLEAN', productName: 'Test', brand: 'Test' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('10. Verification cache hit and TTL expiration behave deterministically', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));

    await setCachedVerification('tl:test:key', { ok: true }, 60);
    const hit1 = await getCachedVerification<{ ok: boolean }>('tl:test:key');
    expect(hit1.hit).toBe(true);
    expect(hit1.value?.ok).toBe(true);

    vi.advanceTimersByTime(61 * 1000);
    const hit2 = await getCachedVerification<{ ok: boolean }>('tl:test:key');
    expect(hit2.hit).toBe(false);
  });

  it('11. Conflicting registry responses trigger SUSPICIOUS & prevent clean verification', async () => {
    const p1 = makeStubRegProvider('provider-stub-1', 'Source One', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Source One',
      status: 'matched',
      record: makeEmzorRecord(),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));
    const p2 = makeStubRegProvider('provider-stub-2', 'Source Two', async () => ({
      providerId: 'provider-stub-2',
      providerName: 'Source Two',
      status: 'matched',
      record: makeEmzorRecord({
        productName: 'UNRELATED ANTIBIOTIC SUSPENSION',
        brand: 'OtherBrand',
        manufacturer: 'Completely Different Company Ltd',
        applicant: 'Completely Different Company Ltd',
        sourceId: 'src-stub-2',
        sourceName: 'Source Two',
      }),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [p1, p2],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: 'Emzor',
        productName: 'Emzor Paracetamol',
        manufacturer: 'Emzor Pharmaceutical Industries Limited',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.consistencyChecks.some((c) => c.field === 'cross_source_conflict')).toBe(true);
    expect(out.structured.authenticityStatus).toBe('SUSPICIOUS');
    expect(out.verdict).toBe('suspicious_discrepancy');
  });

  it('12. Invalid or incomplete OCR output yields INSUFFICIENT_INFORMATION', async () => {
    const emptyProvider = makeStubRegProvider('provider-none', 'Empty Mock', async () => ({
      providerId: 'provider-none',
      providerName: 'Empty Mock',
      status: 'not_found',
      checkedAt: new Date().toISOString(),
      latencyMs: 1,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [emptyProvider],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '',
        brand: '',
        productName: '',
        category: 'medicine',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.registrationStatus).toBe('INSUFFICIENT_INFORMATION');
    expect(out.verdict).toBe('could_not_verify');
  });

  it('13. Authentication provider & manufacturer gateway unavailable stays AUTHENTICITY_UNCONFIRMED', async () => {
    const partner = new ManufacturerVerificationAdapter();
    expect(partner.isConfigured()).toBe(false);

    const provider = makeStubRegProvider('provider-stub-1', 'Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Stub Registry',
      status: 'matched',
      record: makeEmzorRecord(),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [provider],
      alertProvider: makeNoAlertProvider(),
      manufacturerProvider: partner,
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: 'Emzor',
        productName: 'Emzor Paracetamol',
        manufacturer: 'Emzor Pharmaceutical Industries Limited',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        authenticationCode: '9988776655',
        masProvider: 'sproxil',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.registrationStatus).toBe('REGISTERED');
    expect(out.structured.authenticityStatus).toBe('AUTHENTICITY_UNCONFIRMED');
    expect(out.authenticationNotice?.providerId).toBe('sproxil');
  });

  it('14. Prevents false counterfeit claims & keeps registration separate from authenticity in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const provider = makeStubRegProvider('provider-stub-1', 'Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Stub Registry',
      status: 'matched',
      record: makeEmzorRecord(),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [provider],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: 'Emzor',
        productName: 'Emzor Paracetamol',
        manufacturer: 'Emzor Pharmaceutical Industries Limited',
        batchNumber: 'BATCH-CLEAN-01',
        isIdentityConfirmedByUser: true,
        category: 'medicine',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(out.structured.registrationStatus).toBe('REGISTERED');
    expect(out.structured.authenticityStatus).toBe('AUTHENTICITY_UNCONFIRMED');
    expect(out.verdict).toBe('registration_verified');
    expect(out.mandatoryCaveat).toBe(true);
    expect(out.explanation.toLowerCase()).not.toContain('genuine');
  });

  it('15. Security hardening: enforces SSRF allowlists, blocks private/HTTP URLs, enforces rate limits, and redacts scratch PINs', async () => {
    expect(() =>
      assertSafeExternalUrl('https://evil.example.com/lookup', ['greenbook.nafdac.gov.ng'])
    ).toThrow(/UNAPPROVED_EXTERNAL_HOST/);
    expect(() => assertSafeExternalUrl('http://greenbook.nafdac.gov.ng/')).toThrow(
      /INSECURE_PROTOCOL/
    );
    expect(() => assertSafeExternalUrl('https://169.254.169.254/latest/meta-data')).toThrow(
      /PRIVATE_HOST_FORBIDDEN/
    );
    expect(() => assertSafeExternalUrl('https://user:pass@services.nafdac.gov.ng/')).toThrow(
      /URL_USERINFO_FORBIDDEN/
    );

    for (let i = 0; i < 30; i++) {
      expect((await checkClientRateLimit('203.0.113.10', 30)).allowed).toBe(true);
    }
    expect((await checkClientRateLimit('203.0.113.10', 30)).allowed).toBe(false);

    const mas = new NafdacMasAuthenticationProvider();
    const masRes = await mas.authenticate({
      authenticationCode: '998811223344',
      category: 'medicine',
      providerHint: 'sproxil',
    });
    expect(masRes.codeSubmitted).toBe('[PROTECTED_PIN]');
  });

  it('16. NRN-only lookup (without productName, brand, or manufacturer) retrieves official product details without claiming pack is original', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const provider = makeStubRegProvider('provider-stub-1', 'Stub Registry', async () => ({
      providerId: 'provider-stub-1',
      providerName: 'Stub Registry',
      status: 'matched',
      record: makeEmzorRecord(),
      checkedAt: new Date().toISOString(),
      latencyMs: 2,
      sourceCoverage: 'partial',
    }));

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [provider],
      alertProvider: makeNoAlertProvider(),
    });

    const out = await orchestrator.verify(
      {
        registrationNumber: '04-0411',
        isNumberConfirmedByUser: true,
        brand: '',
        productName: '',
        category: 'other',
        persistAudit: false,
      },
      { preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    // Without pack product name, TrueLabel surfaces the official record without treating missing identity as a positive match or mismatch
    expect(out.verdict).toBe('could_not_verify');
    expect(out.structured.authenticityStatus).toBe('AUTHENTICITY_UNCONFIRMED');
    expect(out.mandatoryCaveat).toBe(false);
    expect(out.evidence.registrationResult?.record?.productName).toBe('EMZOR PARACETAMOL');
    expect(out.explanation.toLowerCase()).not.toContain('original');
    expect(out.explanation.toLowerCase()).not.toContain('genuine');
  });
});
