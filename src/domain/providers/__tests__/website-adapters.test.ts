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
} from '@/lib/server/verification-cache';
import { NafdacMasAuthenticationProvider } from '../mas-authentication-provider';
import { IProductRegistrationProvider, ISafetyAlertProvider } from '../types';

function jsonResponse(body: unknown, status = 200, contentType = 'application/json') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': contentType },
  });
}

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

describe('Website-Based Official Verification Adapters & Orchestrator (14 Scenarios)', () => {
  beforeEach(() => {
    clearVerificationCacheForTests();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('1. Successful Green Book lookup (sanitizes symbols, preserves active ingredient & strength)', async () => {
    const fetcher = vi.fn(async () =>
      jsonResponse({
        draw: 1,
        recordsTotal: 1,
        recordsFiltered: 1,
        data: [
          {
            product_id: 5863,
            product_name: 'EMZOR PARACETAMOL#*',
            NAFDAC: '04-0411',
            strength: '500 mg',
            approval_date: '2023-03-28',
            expiry_date: '2028-03-27',
            status: 'Active',
            ingredient: { ingredient_name: 'Paracetamol' },
            form: { name: 'Tablet' },
            applicant: { id: 101, name: 'Emzor Pharmaceutical Industries Limited' },
            product_category: { name: 'Drugs' },
          },
        ],
      })
    ) as unknown as typeof fetch;

    const greenbook = new NafdacGreenbookProvider({ fetcher });
    const res = await greenbook.lookupByNumber('04-0411', 'medicine');

    expect(res.status).toBe('matched');
    expect(res.record?.registrationNumber).toBe('04-0411');
    expect(res.record?.productName).toBe('EMZOR PARACETAMOL');
    expect(res.record?.applicant).toBe('Emzor Pharmaceutical Industries Limited');
    expect(res.record?.activeIngredients).toBe('Paracetamol');
    expect(res.record?.strength).toBe('500 mg');
    expect(res.record?.dosageForm).toBe('Tablet');
    expect(res.record?.isOfficialSource).toBe(true);
    expect(res.record?.evidenceClassification).toBe('independently_verified_official');
  });

  it('2. Successful iRIMS lookup via public verification endpoint (and rejects name-only search)', async () => {
    const fetcher = vi.fn(async () =>
      jsonResponse({
        success: true,
        status: 'valid',
        data: {
          registration_no: '04-1234',
          brand_name: 'MEDIK 55',
          common_name: 'Paracetamol 500mg + Caffeine 30mg',
          dosage_form: 'Tablet',
          holder: 'Gracure Pharmaceuticals Ltd',
          registration_date: '2022-05-10',
          expiry_date: '2027-05-09',
        },
      })
    ) as unknown as typeof fetch;

    const irims = new NafdacIRIMSAdapter({ fetcher });
    const nrnRes = await irims.lookupByNumber('04-1234', 'medicine');

    expect(nrnRes.status).toBe('matched');
    expect(nrnRes.record?.registrationNumber).toBe('04-1234');
    expect(nrnRes.record?.productName).toBe('Paracetamol 500mg + Caffeine 30mg');
    expect(nrnRes.record?.brand).toBe('MEDIK 55');
    expect(nrnRes.record?.applicant).toBe('Gracure Pharmaceuticals Ltd');

    const nameRes = await irims.searchByName({ productName: 'Medik 55' });
    expect(nameRes.status).toBe('unavailable');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('3. Product not found returns NOT_FOUND cleanly without claiming counterfeit', async () => {
    const fetcher = vi.fn(async () =>
      jsonResponse({ draw: 1, recordsTotal: 0, recordsFiltered: 0, data: [] })
    ) as unknown as typeof fetch;

    const irimsFetcher = vi.fn(async () =>
      jsonResponse({ success: true, status: 'not_found', data: null })
    ) as unknown as typeof fetch;

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [
        new NafdacGreenbookProvider({ fetcher }),
        new NafdacIRIMSAdapter({ fetcher: irimsFetcher }),
      ],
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
    const greenbook = new NafdacGreenbookProvider({
      fetcher: vi.fn(async () =>
        jsonResponse({
          data: [
            {
              product_id: 5863,
              product_name: 'EMZOR PARACETAMOL',
              NAFDAC: '04-0411',
              status: 'Active',
              expiry_date: '2028-03-27',
              applicant: { name: 'Emzor Pharmaceutical Industries Limited' },
            },
          ],
        })
      ) as unknown as typeof fetch,
    });

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [greenbook],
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
    const greenbook = new NafdacGreenbookProvider({
      fetcher: vi.fn(async () =>
        jsonResponse({
          data: [
            {
              product_id: 5863,
              product_name: 'EMZOR PARACETAMOL',
              NAFDAC: '04-0411',
              status: 'Active',
              expiry_date: '2028-03-27',
              applicant: { name: 'Emzor Pharmaceutical Industries Limited' },
            },
          ],
        })
      ) as unknown as typeof fetch,
    });

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [greenbook],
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
    expect(out.structured.consistencyChecks.some((c) => c.field === 'manufacturer_or_applicant' && c.status === 'mismatch')).toBe(true);
    expect(out.verdict).toBe('suspicious_discrepancy');
  });

  it('6. Product name mismatch + strength conflict detected cleanly', async () => {
    const greenbook = new NafdacGreenbookProvider({
      fetcher: vi.fn(async () =>
        jsonResponse({
          data: [
            {
              product_id: 5863,
              product_name: 'EMZOR PARACETAMOL',
              NAFDAC: '04-0411',
              strength: '500 mg',
              status: 'Active',
              expiry_date: '2028-03-27',
              ingredient: { ingredient_name: 'Paracetamol' },
              form: { name: 'Tablet' },
              applicant: { name: 'Emzor Pharmaceutical Industries Limited' },
            },
          ],
        })
      ) as unknown as typeof fetch,
    });

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [greenbook],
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
    expect(out.structured.consistencyChecks.some((c) => c.field === 'product_name' && c.status === 'mismatch')).toBe(true);
    expect(out.structured.consistencyChecks.some((c) => c.field === 'strength' && c.status === 'mismatch')).toBe(true);
  });

  it('7. Source timeout yields SOURCE_UNAVAILABLE (never NOT_FOUND or false negative)', async () => {
    const timeoutFetcher = vi.fn(async () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }) as unknown as typeof fetch;

    const greenbook = new NafdacGreenbookProvider({ fetcher: timeoutFetcher });
    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [greenbook],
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

  it('8. Source unavailable (HTTP 503) is never cached and does not override valid primary official match', async () => {
    const brokenFetcher = vi.fn(async () => jsonResponse({ error: 'down' }, 503)) as unknown as typeof fetch;
    const irims = new NafdacIRIMSAdapter({ fetcher: brokenFetcher });

    // Call twice: HTTP 503 must NOT be cached
    const r1 = await irims.lookupByNumber('04-0411', 'medicine');
    const r2 = await irims.lookupByNumber('04-0411', 'medicine');
    expect(r1.status).toBe('unavailable');
    expect(r2.status).toBe('unavailable');
    expect(r2.cached).toBeFalsy();
    expect(brokenFetcher).toHaveBeenCalledTimes(2);

    // Alongside working Green Book, result stays valid REGISTERED!
    const workingGb = new NafdacGreenbookProvider({
      fetcher: vi.fn(async () =>
        jsonResponse({
          data: [
            {
              product_id: 5863,
              product_name: 'EMZOR PARACETAMOL',
              NAFDAC: '04-0411',
              status: 'Active',
              expiry_date: '2028-03-27',
              applicant: { name: 'Emzor Pharmaceutical Industries Limited' },
            },
          ],
        })
      ) as unknown as typeof fetch,
    });

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [workingGb, irims],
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

  it('9. Malformed or non-JSON source response fails closed to SOURCE_UNAVAILABLE', async () => {
    const htmlFetcher = vi.fn(
      async () =>
        new Response('<html><body>Maintenance</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })
    ) as unknown as typeof fetch;

    const greenbook = new NafdacGreenbookProvider({ fetcher: htmlFetcher });
    const res = await greenbook.lookupByNumber('04-0411', 'medicine');

    expect(res.status).toBe('unavailable');
    expect(res.errorMessage).toContain('NON_JSON_RESPONSE');
  });

  it('10. Cache hit and expiration (12h positive TTL vs 15m negative TTL)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));

    const posFetcher = vi.fn(async () =>
      jsonResponse({
        data: [
          {
            product_id: 5863,
            product_name: 'EMZOR PARACETAMOL',
            NAFDAC: '04-0411',
            status: 'Active',
            expiry_date: '2028-03-27',
            applicant: { name: 'Emzor' },
          },
        ],
      })
    ) as unknown as typeof fetch;

    const greenbook = new NafdacGreenbookProvider({ fetcher: posFetcher });
    const first = await greenbook.lookupByNumber('04-0411', 'medicine');
    expect(first.cached).toBeFalsy();
    expect(posFetcher).toHaveBeenCalledTimes(1);

    // Advance 2 hours -> cache hit
    vi.advanceTimersByTime(2 * 60 * 60 * 1000);
    const second = await greenbook.lookupByNumber('04-0411', 'medicine');
    expect(second.cached).toBe(true);
    expect(posFetcher).toHaveBeenCalledTimes(1);

    // Advance past 12h positive TTL -> expires & re-fetches
    vi.advanceTimersByTime(11 * 60 * 60 * 1000);
    const third = await greenbook.lookupByNumber('04-0411', 'medicine');
    expect(third.cached).toBeFalsy();
    expect(posFetcher).toHaveBeenCalledTimes(2);

    // Negative result caches short (15m) and expires cleanly
    const negFetcher = vi.fn(async () =>
      jsonResponse({ success: true, status: 'not_found', data: null })
    ) as unknown as typeof fetch;
    const irims = new NafdacIRIMSAdapter({ fetcher: negFetcher });
    await irims.lookupByNumber('09-0001', 'medicine');
    const negHit = await irims.lookupByNumber('09-0001', 'medicine');
    expect(negHit.cached).toBe(true);
    vi.advanceTimersByTime(16 * 60 * 1000);
    await irims.lookupByNumber('09-0001', 'medicine');
    expect(negFetcher).toHaveBeenCalledTimes(2);
  });

  it('11. Conflicting official registry responses trigger SUSPICIOUS & prevent clean verification', async () => {
    const gb = new NafdacGreenbookProvider({
      fetcher: vi.fn(async () =>
        jsonResponse({
          data: [
            {
              product_id: 1,
              product_name: 'EMZOR PARACETAMOL',
              NAFDAC: '04-0411',
              status: 'Active',
              expiry_date: '2028-03-27',
              applicant: { name: 'Emzor Pharmaceutical Industries Limited' },
            },
          ],
        })
      ) as unknown as typeof fetch,
    });

    const irims = new NafdacIRIMSAdapter({
      fetcher: vi.fn(async () =>
        jsonResponse({
          success: true,
          status: 'valid',
          data: {
            registration_no: '04-0411',
            brand_name: 'UNRELATED ANTIBIOTIC SUSPENSION',
            common_name: 'Amoxicillin',
            holder: 'Completely Different Company Ltd',
            expiry_date: '2028-01-01',
          },
        })
      ) as unknown as typeof fetch,
    });

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [gb, irims],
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
    const emptyProvider: IProductRegistrationProvider = {
      id: 'provider-none',
      name: 'Empty Mock',
      coverage: 'partial',
      isLiveOfficialApi: false,
      usesCuratedOfficialSources: false,
      lookupByNumber: vi.fn(async () => ({
        providerId: 'provider-none',
        providerName: 'Empty Mock',
        status: 'not_found' as const,
        checkedAt: new Date().toISOString(),
        latencyMs: 1,
        sourceCoverage: 'partial' as const,
      })),
      searchByName: vi.fn(async () => ({
        providerId: 'provider-none',
        providerName: 'Empty Mock',
        status: 'not_found' as const,
        checkedAt: new Date().toISOString(),
        latencyMs: 1,
        sourceCoverage: 'partial' as const,
      })),
    };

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
    const partnerRes = await partner.authenticate({
      authenticationCode: '9988776655',
      productName: 'Emzor Paracetamol',
      category: 'medicine',
    });
    expect(partnerRes.status).toBe('unavailable');

    const greenbook = new NafdacGreenbookProvider({
      fetcher: vi.fn(async () =>
        jsonResponse({
          data: [
            {
              product_id: 5863,
              product_name: 'EMZOR PARACETAMOL',
              NAFDAC: '04-0411',
              status: 'Active',
              expiry_date: '2028-03-27',
              applicant: { name: 'Emzor Pharmaceutical Industries Limited' },
            },
          ],
        })
      ) as unknown as typeof fetch,
    });

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [greenbook],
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

  it('14. Prevents false counterfeit claims & keeps registration separate from authenticity', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const liveAlerts = new NafdacSafetyAlertProvider({
      fetcher: vi.fn(async () =>
        jsonResponse([
          {
            id: 401,
            date: '2026-10-12T00:00:00',
            link: 'https://nafdac.gov.ng/public-alert-emzor/',
            title: { rendered: 'Public Alert on Some Other Batch' },
            excerpt: { rendered: '<p>Recall advisory for batch XY999 only.</p>' },
          },
        ])
      ) as unknown as typeof fetch,
    });

    const gb = new NafdacGreenbookProvider({
      fetcher: vi.fn(async () =>
        jsonResponse({
          data: [
            {
              product_id: 5863,
              product_name: 'EMZOR PARACETAMOL',
              NAFDAC: '04-0411',
              status: 'Active',
              expiry_date: '2028-03-27',
              applicant: { name: 'Emzor Pharmaceutical Industries Limited' },
            },
          ],
        })
      ) as unknown as typeof fetch,
    });

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [gb],
      alertProvider: liveAlerts,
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
    // Must NEVER be AUTHENTICITY_CONFIRMED based solely on registration match!
    expect(out.structured.authenticityStatus).toBe('AUTHENTICITY_UNCONFIRMED');
    expect(out.verdict).toBe('registration_verified');
    expect(out.mandatoryCaveat).toBe(true);
    expect(out.explanation.toLowerCase()).not.toContain('genuine');
  });

  it('15. Security hardening: enforces SSRF host allowlists, blocks private/HTTP URLs, enforces rate limits, and redacts scratch PINs', async () => {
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
    expect(
      assertSafeExternalUrl('https://greenbook.nafdac.gov.ng/?draw=1', ['greenbook.nafdac.gov.ng'])
        .hostname
    ).toBe('greenbook.nafdac.gov.ng');

    // Rate limiting works cleanly per client identifier
    for (let i = 0; i < 30; i++) {
      const ok = await checkClientRateLimit('203.0.113.10', 30);
      expect(ok.allowed).toBe(true);
    }
    const blocked = await checkClientRateLimit('203.0.113.10', 30);
    expect(blocked.allowed).toBe(false);

    // Real MAS scratch PIN is ALWAYS redacted regardless of NODE_ENV
    const mas = new NafdacMasAuthenticationProvider();
    const masRes = await mas.authenticate({
      authenticationCode: '998811223344',
      category: 'medicine',
      providerHint: 'sproxil',
    });
    expect(masRes.codeSubmitted).toBe('[PROTECTED_PIN]');
    expect(masRes.codeSubmitted).not.toContain('998811223344');
  });

  it('16. NRN-only lookup (without productName, brand, or manufacturer) retrieves full official product details without claiming pack is original', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const gb = new NafdacGreenbookProvider({
      fetcher: vi.fn(async () =>
        jsonResponse({
          data: [
            {
              product_id: 5863,
              product_name: 'EMZOR PARACETAMOL',
              NAFDAC: '04-0411',
              strength: '500 mg',
              approval_date: '2023-03-28',
              expiry_date: '2028-03-27',
              status: 'Active',
              ingredient: { ingredient_name: 'Paracetamol' },
              form: { name: 'Tablet' },
              applicant: { name: 'Emzor Pharmaceutical Industries Limited' },
              product_category: { name: 'Drugs' },
            },
          ],
        })
      ) as unknown as typeof fetch,
    });

    const orchestrator = new VerificationOrchestrator({
      registrationProviders: [gb],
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

    expect(out.verdict).toBe('registration_verified');
    expect(out.structured.registrationStatus).toBe('REGISTERED');
    expect(out.structured.authenticityStatus).toBe('AUTHENTICITY_UNCONFIRMED');
    expect(out.mandatoryCaveat).toBe(true);
    expect(out.evidence.registrationResult?.record?.productName).toBe('EMZOR PARACETAMOL');
    expect(out.evidence.registrationResult?.record?.applicant).toBe(
      'Emzor Pharmaceutical Industries Limited'
    );
    expect(out.evidence.registrationResult?.record?.activeIngredients).toBe('Paracetamol');
    expect(out.evidence.registrationResult?.record?.dosageForm).toBe('Tablet');
    expect(out.evidence.registrationResult?.record?.strength).toBe('500 mg');
    expect(out.explanation.toLowerCase()).not.toContain('original');
    expect(out.explanation.toLowerCase()).not.toContain('genuine');
  });
});
