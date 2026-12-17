import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  NAFDAC_LIVE_LOOKUP,
} from '../types';
import { NafdacGreenbookProvider } from '../nafdac-greenbook-provider';
import { NafdacIRIMSAdapter } from '../nafdac-irims-provider';
import { NafdacSafetyAlertProvider } from '../safety-alert-provider';
import { VerificationOrchestrator } from '../verification-orchestrator';
import { POST as verifyPost } from '@/app/api/verify/route';
import { GET as lookupGet } from '@/app/api/lookup/route';
import { clearVerificationCacheForTests } from '@/lib/server/verification-cache';

function isNafdacHost(input: RequestInfo | URL): boolean {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    return host === 'nafdac.gov.ng' || host.endsWith('.nafdac.gov.ng');
  } catch {
    return urlStr.toLowerCase().includes('nafdac.gov.ng');
  }
}

describe('Strict Offline Guard: Zero Outbound NAFDAC Network Requests (NAFDAC_LIVE_LOOKUP = false)', () => {
  const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
    if (isNafdacHost(input)) {
      throw new Error(`FORBIDDEN_NAFDAC_NETWORK_CALL: Attempted outbound request to ${String(input)}`);
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });

  beforeEach(() => {
    clearVerificationCacheForTests();
    fetchSpy.mockClear();
    vi.stubGlobal('fetch', fetchSpy);
    // Attempt to override every legacy env toggle — none may enable outbound NAFDAC calls
    vi.stubEnv('ENABLE_LIVE_PUBLIC_VERIFICATION_IN_TEST', 'true');
    vi.stubEnv('NAFDAC_GREENBOOK_PUBLIC_ENABLED', 'true');
    vi.stubEnv('NAFDAC_PUBLIC_ALERTS_ENABLED', 'true');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('1. NAFDAC_LIVE_LOOKUP constant is strictly false in code', () => {
    expect(NAFDAC_LIVE_LOOKUP).toBe(false);
  });

  it('2. Green Book, iRIMS, and Safety Alert providers make zero outbound calls even when env flags are true', async () => {
    const injectedFetcher = vi.fn(async (input: RequestInfo | URL) => {
      throw new Error(`FORBIDDEN_INJECTED_FETCHER_CALL: ${String(input)}`);
    }) as unknown as typeof fetch;

    const gb = new NafdacGreenbookProvider({ fetcher: injectedFetcher, enableInTest: true });
    const irims = new NafdacIRIMSAdapter({ fetcher: injectedFetcher, enableInTest: true });
    const alerts = new NafdacSafetyAlertProvider({ fetcher: injectedFetcher, enableLiveAlerts: true });

    const gbByNum = await gb.lookupByNumber('04-0411', 'medicine');
    const gbByName = await gb.searchByName({ productName: 'Emzor Paracetamol', category: 'medicine' });
    const irimsByNum = await irims.lookupByNumber('04-0411', 'medicine');
    const alertRes = await alerts.findAlerts({
      batchNumber: 'BATCH-1',
      productName: 'Emzor Paracetamol',
      brand: 'Emzor',
      category: 'medicine',
    });

    expect(gbByNum.status).toBe('unavailable');
    expect(gbByName.status).toBe('unavailable');
    expect(irimsByNum.status).toBe('unavailable');
    expect(['no_alert', 'alert_found', 'brand_advisory_only']).toContain(alertRes.status);

    expect(injectedFetcher).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('3. VerificationOrchestrator & API routes (/api/verify, /api/lookup) never call nafdac.gov.ng', async () => {
    const orchestrator = new VerificationOrchestrator();
    await orchestrator.verify({
      registrationNumber: 'A1-7128',
      isNumberConfirmedByUser: true,
      brand: 'McVities',
      productName: 'Digestive the original',
      manufacturer: 'Pladis',
      isIdentityConfirmedByUser: true,
      category: 'food',
      expiryDate: '131026',
      persistAudit: false,
    });

    const verifyReq = new NextRequest('http://localhost:3000/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        registrationNumber: 'A1-7128',
        isNumberConfirmedByUser: true,
        brand: 'McVities',
        productName: 'Digestive the original',
        manufacturer: 'Pladis',
        isIdentityConfirmedByUser: true,
        category: 'food',
        expiryDate: '131026',
      }),
    });
    const verifyRes = await verifyPost(verifyReq);
    expect(verifyRes.status).toBe(200);

    const lookupReq = new NextRequest('http://localhost:3000/api/lookup?regNo=04-0411&category=medicine');
    const lookupRes = await lookupGet(lookupReq);
    expect([200, 500]).toContain(lookupRes.status);

    const nafdacCalls = fetchSpy.mock.calls.filter(([url]) => isNafdacHost(url));
    expect(nafdacCalls).toEqual([]);
  });
});
