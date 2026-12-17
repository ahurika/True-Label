/**
 * ============================================================================
 * TRUELABEL DOMAIN: GS1 TRACEABILITY & DATAMATRIX PROVIDER
 * Handles parsing, validation and resolution of GS1 DataMatrix and barcodes.
 * Complies with NAFDAC Traceability Strategy & GS1 Nigeria Scan2Verify.
 * ============================================================================
 */

import { z } from 'zod';
import {
  ITraceabilityProvider,
  TraceabilityQuery,
  TraceabilityProviderResult,
} from './types';
import {
  CACHE_TTL_SECONDS,
  fetchWithRetry,
  getCachedVerification,
  setCachedVerification,
} from '@/lib/server/verification-cache';

const Gs1PartnerResponseSchema = z.object({
  isTraceable: z.boolean().optional(),
  gtinRegistered: z.boolean().optional(),
  productName: z.string().optional(),
  brandOwner: z.string().optional(),
  countryOfOrigin: z.string().optional(),
  message: z.string().optional(),
});

/**
 * Calculates GS1 Modulo-10 check digit for GTIN-8, GTIN-12, GTIN-13, and GTIN-14.
 */
export function calculateGtinCheckDigit(digitsWithoutCheck: string): number {
  const digits = digitsWithoutCheck.replace(/\D/g, '');
  let sum = 0;
  // Starting from the rightmost digit before check digit, alternate multipliers 3 and 1
  let multiplier = 3;
  for (let i = digits.length - 1; i >= 0; i--) {
    const digitChar = digits[i] ?? '0';
    sum += parseInt(digitChar, 10) * multiplier;
    multiplier = multiplier === 3 ? 1 : 3;
  }
  const remainder = sum % 10;
  return remainder === 0 ? 0 : 10 - remainder;
}

/**
 * Validates whether a GTIN string has a valid length and check digit.
 */
export function validateGtin(gtin: string): { isValid: boolean; normalized?: string; error?: string } {
  const cleaned = gtin.replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(cleaned.length)) {
    return {
      isValid: false,
      error: `Invalid GTIN length (${cleaned.length} digits). Expected 8, 12, 13, or 14 digits.`,
    };
  }

  // Pad to 14 digits for standard GS1 comparison
  const padded14 = cleaned.padStart(14, '0');
  const body = padded14.slice(0, 13);
  const checkChar = padded14[13] ?? '0';
  const providedCheck = parseInt(checkChar, 10);
  const calculatedCheck = calculateGtinCheckDigit(body);

  if (providedCheck !== calculatedCheck) {
    return {
      isValid: false,
      error: `Invalid GTIN check digit. Provided: ${providedCheck}, Calculated: ${calculatedCheck}.`,
    };
  }

  return { isValid: true, normalized: padded14 };
}

/**
 * Parses raw GS1 barcode / DataMatrix strings containing Application Identifiers (AI).
 * Supports standard bracketed format e.g.:
 * "(01)06151100000000(17)261130(10)B2024X(21)SN12345678"
 * as well as unbracketed / FNC1 element strings:
 * "01061511000000001726113010B2024X\x1d21SN12345678"
 */
export function parseGs1DataMatrix(rawInput: string): {
  gtin?: string;
  batchNumber?: string;
  expiryDate?: string;
  serialNumber?: string;
  rawParsed: Record<string, string>;
} {
  const rawParsed: Record<string, string> = {};
  if (!rawInput || typeof rawInput !== 'string') {
    return { rawParsed };
  }

  const cleaned = rawInput.trim();

  // 1. Try Bracketed AI syntax: (01)...(17)...(10)...(21)...
  const bracketMatches = Array.from(cleaned.matchAll(/\((\d{2,4})\)([^()]+)/g));
  if (bracketMatches.length > 0) {
    for (const match of bracketMatches) {
      const ai = match[1];
      const val = match[2]?.trim();
      if (ai && val) {
        rawParsed[ai] = val;
      }
    }
  } else {
    // 2. Parse fixed/variable length standard GS1 stream
    let stream = cleaned.replace(/[\x1d\x1e]/g, '\u001D'); // Normalize GS separator

    // Check for AI 01 (GTIN: 14 fixed digits)
    if (stream.startsWith('01') && stream.length >= 16) {
      rawParsed['01'] = stream.slice(2, 16);
      stream = stream.slice(16);
    }

    // Check for AI 17 (Expiry: 6 fixed digits YYMMDD)
    if (stream.startsWith('17') && stream.length >= 8) {
      rawParsed['17'] = stream.slice(2, 8);
      stream = stream.slice(8);
    }

    // Check for variable fields separated by \u001D or remaining stream
    const segments = stream.split('\u001D');
    for (const seg of segments) {
      if (seg.startsWith('10')) {
        rawParsed['10'] = seg.slice(2);
      } else if (seg.startsWith('21')) {
        rawParsed['21'] = seg.slice(2);
      }
    }
  }

  // Format expiry date from YYMMDD to YYYY-MM-DD
  let formattedExpiry: string | undefined;
  if (rawParsed['17'] && rawParsed['17'].length === 6) {
    const yy = parseInt(rawParsed['17'].slice(0, 2), 10);
    const mm = rawParsed['17'].slice(2, 4);
    const dd = rawParsed['17'].slice(4, 6);
    const year = yy >= 50 ? 1900 + yy : 2000 + yy;
    formattedExpiry = `${year}-${mm}-${dd}`;
  }

  return {
    gtin: rawParsed['01'],
    batchNumber: rawParsed['10'],
    expiryDate: formattedExpiry || rawParsed['17'],
    serialNumber: rawParsed['21'],
    rawParsed,
  };
}

/**
 * GS1 Nigeria / NAFDAC TIS Traceability Provider
 */
export class Gs1TraceabilityProvider implements ITraceabilityProvider {
  readonly id = 'provider-gs1-traceability';
  readonly name = 'GS1 Nigeria Traceability & NAFDAC Scan2Verify';

  private baseUrl?: string;
  private apiKey?: string;
  private customFetcher?: typeof fetch;

  constructor(options?: { baseUrl?: string; apiKey?: string; fetcher?: typeof fetch }) {
    this.baseUrl = options?.baseUrl || process.env.GS1_NIGERIA_TRACEABILITY_URL?.trim();
    this.apiKey = options?.apiKey || process.env.GS1_NIGERIA_API_KEY?.trim();
    this.customFetcher = options?.fetcher;
  }


  async resolveTraceability(query: TraceabilityQuery): Promise<TraceabilityProviderResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();

    // 1. If raw barcode string was provided, parse GS1 fields
    let parsedGtin = query.gtin;
    let parsedBatch = query.batchNumber;
    let parsedExpiry = query.expiryDate;
    let parsedSerial = query.serialNumber;

    if (query.rawBarcode) {
      const parsed = parseGs1DataMatrix(query.rawBarcode);
      if (parsed.gtin) parsedGtin = parsed.gtin;
      if (parsed.batchNumber) parsedBatch = parsed.batchNumber;
      if (parsed.expiryDate) parsedExpiry = parsed.expiryDate;
      if (parsed.serialNumber) parsedSerial = parsed.serialNumber;
    }

    if (!parsedGtin) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'not_traceable',
        checkedAt,
        latencyMs: Date.now() - startTime,
        errorMessage: 'No GS1 GTIN or 2D barcode data found on package.',
      };
    }

    // 2. Validate GTIN
    const gtinValidation = validateGtin(parsedGtin);
    if (!gtinValidation.isValid) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'not_traceable',
        parsedData: {
          gtin: parsedGtin,
          batchNumber: parsedBatch,
          expiryDate: parsedExpiry,
          serialNumber: parsedSerial,
        },
        checkedAt,
        latencyMs: Date.now() - startTime,
        errorMessage: gtinValidation.error,
      };
    }

    const normGtin = gtinValidation.normalized!;

    // Only query external GS1 traceability resolver when BOTH authorized endpoint URL
    // and partner API credentials are explicitly configured (gs1ng.org exposes no public lookup API).
    if (this.baseUrl && this.apiKey) {
      const cacheKey = `tl:gs1:${normGtin}:${parsedBatch || ''}:${parsedSerial || ''}`;
      const cached = await getCachedVerification<TraceabilityProviderResult>(cacheKey);
      if (cached.hit && cached.value) {
        return { ...cached.value, latencyMs: Date.now() - startTime };
      }

      try {
        const endpoint = `${this.baseUrl.replace(/\/+$/, '')}/v1/verify`;
        const init: RequestInit = {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            gtin: normGtin,
            serialNumber: parsedSerial,
            batchNumber: parsedBatch,
          }),
        };

        const res = this.customFetcher
          ? await this.customFetcher(endpoint, init)
          : await fetchWithRetry(endpoint, init, { timeoutMs: 4500, maxRetries: 1 });

        if (!res.ok) {
          return {
            providerId: this.id,
            providerName: this.name,
            status: 'unavailable',
            parsedData: {
              gtin: normGtin,
              batchNumber: parsedBatch,
              expiryDate: parsedExpiry,
              serialNumber: parsedSerial,
            },
            checkedAt,
            latencyMs: Date.now() - startTime,
            errorMessage: `GS1 traceability service returned HTTP ${res.status}`,
          };
        }

        const parsed = Gs1PartnerResponseSchema.safeParse(await res.json());
        if (!parsed.success) {
          return {
            providerId: this.id,
            providerName: this.name,
            status: 'unavailable',
            parsedData: {
              gtin: normGtin,
              batchNumber: parsedBatch,
              expiryDate: parsedExpiry,
              serialNumber: parsedSerial,
            },
            checkedAt,
            latencyMs: Date.now() - startTime,
            errorMessage: 'Malformed response from GS1 traceability service',
          };
        }

        const d = parsed.data;
        const resolved: TraceabilityProviderResult = {
          providerId: this.id,
          providerName: this.name,
          status: d.isTraceable
            ? 'verified_traceable'
            : d.gtinRegistered
              ? 'gtin_registered'
              : 'unregistered_gtin',
          parsedData: {
            gtin: normGtin,
            batchNumber: parsedBatch,
            expiryDate: parsedExpiry,
            serialNumber: parsedSerial,
          },
          productName: d.productName,
          brandOwner: d.brandOwner,
          countryOfOrigin: d.countryOfOrigin,
          message: d.message,
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
        await setCachedVerification(cacheKey, resolved, CACHE_TTL_SECONDS.REGISTRY_POSITIVE);
        return resolved;
      } catch {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          parsedData: {
            gtin: normGtin,
            batchNumber: parsedBatch,
            expiryDate: parsedExpiry,
            serialNumber: parsedSerial,
          },
          checkedAt,
          latencyMs: Date.now() - startTime,
          errorMessage: 'GS1 Traceability service timed out or could not be reached.',
        };
      }
    }

    // Local structural resolution (offline/local parsing)
    // Prefix 615 designates GS1 Nigeria allocation, but does not prove enterprise membership or registration without resolver.
    const isNigerianPrefix = normGtin.startsWith('0615') || normGtin.startsWith('615');

    return {
      providerId: this.id,
      providerName: this.name,
      status: 'structure_valid',
      parsedData: {
        gtin: normGtin,
        batchNumber: parsedBatch,
        expiryDate: parsedExpiry,
        serialNumber: parsedSerial,
      },
      productName: undefined,
      brandOwner: undefined,
      countryOfOrigin: isNigerianPrefix ? 'Nigeria (GS1 Prefix 615)' : undefined,
      message:
        'Barcode syntax and check digit valid (local parse). Live serialization verification requires GS1 Nigeria integration.',
      checkedAt,
      latencyMs: Date.now() - startTime,
    };
  }
}

export { Gs1TraceabilityProvider as GS1VerificationAdapter };
