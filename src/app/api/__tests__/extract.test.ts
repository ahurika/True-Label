import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { POST as extractRoute } from '../extract/route';
import { POST as scansRoute } from '../scans/route';
import { parsePackText } from '@/lib/ocr/pack-parser';
import { NextRequest } from 'next/server';

describe('/api/extract Route', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('extracts structured packaging fields in test environment with test-fixture source', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    delete process.env.GEMINI_API_KEY;
    const req = new NextRequest('http://localhost:3000/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: 'mock_base64_payload',
      }),
    });

    const res = await extractRoute(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.source).toBe('test-fixture');
    expect(data.isLiveAi).toBe(false);
    expect(data.data).toBeDefined();
    expect(data.data.registrationNumber).toBeDefined();
    expect(data.data.brandName).toBeDefined();
    expect(data.data.productName).toBeDefined();
    expect(data.data.category).toBeDefined();
  });

  it('reports status 503 blocked when GEMINI_API_KEY is missing outside test environment', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.GEMINI_API_KEY;

    const req = new NextRequest('http://localhost:3000/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: 'mock_base64_payload',
      }),
    });

    const res = await extractRoute(req);
    expect(res.status).toBe(503);

    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.status).toBe('blocked');
    expect(data.error).toBe('AI_CREDENTIALS_MISSING');
    expect(data.canFallbackToManual).toBe(true);
  });

  it('blocks external Gemini image processing until privacy approval', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const req = new NextRequest('http://localhost:3000/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: 'in-memory-image-payload' }),
    });

    const res = await extractRoute(req);
    const data = await res.json();
    expect(res.status).toBe(503);
    expect(data.error).toBe('GEMINI_PRIVACY_REVIEW_REQUIRED');
    expect(data.canFallbackToManual).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('blocks scan images before creating a persistent scan record', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const req = new NextRequest('http://localhost:3000/api/scans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: 'in-memory-image-payload', consentGranted: true }),
    });

    const res = await scansRoute(req);
    const data = await res.json();
    expect(res.status).toBe(503);
    expect(data.code).toBe('GEMINI_PRIVACY_REVIEW_REQUIRED');
    expect(data.canFallbackToManual).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('accepts local OCR text without transmitting an image to Gemini', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const req = new NextRequest('http://localhost:3000/api/scans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ocrText: 'Orange juice drink 500 ml Batch K9 EXP 12/2027',
        ocrConfidence: 0.92,
        consentGranted: true,
      }),
    });

    const res = await scansRoute(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.source).toBe('local-ocr');
    expect(data.data.category).toBe('beverage');
    expect(data.data.confidenceScore).toBe(0.92);
    expect(data.data.batchNumber).toBe('K9');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('parsePackText correctly parses medicine packaging text', () => {
    const ocrText = `
      Emzor Pharmaceutical Industries Ltd
      Paracetamol 500mg Tablets
      NAFDAC REG NO: 04-1234
      BATCH: B2026-X1
      EXP: 12/2028
    `;
    const result = parsePackText(ocrText);
    expect(result.category).toBe('medicine');
    expect(result.brandName).toBe('Emzor');
    expect(result.registrationNumber).toBe('04-1234');
    expect(result.strength).toBe('500mg');
  });

  it('parsePackText correctly parses food packaging text', () => {
    const ocrText = `
      Flour Mills of Nigeria Plc
      Golden Penny Semovita
      NAFDAC REG NO: 01-0812
      BATCH: S2026-09
    `;
    const result = parsePackText(ocrText);
    expect(result.category).toBe('food');
    expect(result.brandName).toBe('Golden Penny');
    expect(result.registrationNumber).toBe('01-0812');
  });

  it('does not classify a volume unit as medicine', () => {
    expect(parsePackText('Net content 500 ml').category).toBe('other');
  });

  it('classifies explicitly labelled beverages deterministically', () => {
    expect(parsePackText('Orange juice drink 500 ml').category).toBe('beverage');
    expect(parsePackText('Bottled drinking water 500 ml').category).toBe('water');
  });
});
