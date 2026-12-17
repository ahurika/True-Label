/**
 * ============================================================================
 * TRUELABEL ADAPTER: PARTICIPATING MANUFACTURER VERIFICATION
 * Executes serialized or batch verification ONLY when authorized partner
 * credentials (MANUFACTURER_VERIFICATION_API_URL + API_KEY) are configured.
 * Never fabricates manufacturer responses or scrapes private portals.
 * ============================================================================
 */

import { z } from 'zod';
import {
  IPackAuthenticationProvider,
  PackAuthenticationQuery,
  PackAuthenticationResult,
} from './types';
import { fetchWithRetry } from '@/lib/server/verification-cache';

const ManufacturerVerifyResponseSchema = z.object({
  authenticated: z.boolean(),
  alreadyVerified: z.boolean().optional(),
  firstVerifiedAt: z.string().optional(),
  manufacturerName: z.string().optional(),
  message: z.string().optional(),
});

export class ManufacturerVerificationAdapter implements IPackAuthenticationProvider {
  readonly id = 'provider-manufacturer-partner';
  readonly name = 'Authorized Brand-Owner Verification Gateway';

  private apiUrl?: string;
  private apiKey?: string;
  private customFetcher?: typeof fetch;

  constructor(options?: {
    apiUrl?: string;
    apiKey?: string;
    fetcher?: typeof fetch;
  }) {
    this.apiUrl = options?.apiUrl || process.env.MANUFACTURER_VERIFICATION_API_URL?.trim();
    this.apiKey = options?.apiKey || process.env.MANUFACTURER_VERIFICATION_API_KEY?.trim();
    this.customFetcher = options?.fetcher;
  }

  isConfigured(): boolean {
    return Boolean(this.apiUrl && this.apiKey);
  }

  async authenticate(query: PackAuthenticationQuery): Promise<PackAuthenticationResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();
    const code = query.authenticationCode.trim();
    const safeCode = '[PROTECTED_PIN]';

    if (!this.isConfigured()) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        codeSubmitted: safeCode,
        message:
          'No authorized manufacturer authentication API is configured for this product. Independent physical authentication cannot be performed automatically.',
        checkedAt,
        latencyMs: Date.now() - startTime,
      };
    }

    try {
      const endpoint = `${this.apiUrl!.replace(/\/+$/, '')}/verify`;
      const init: RequestInit = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          code,
          brand: query.brand,
          productName: query.productName,
          manufacturer: query.manufacturer,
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
          codeSubmitted: safeCode,
          message: `Manufacturer verification partner returned HTTP ${res.status}.`,
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }

      const parsed = ManufacturerVerifyResponseSchema.safeParse(await res.json());
      if (!parsed.success) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'unavailable',
          codeSubmitted: safeCode,
          message: 'Unexpected response format from manufacturer verification partner.',
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }

      const data = parsed.data;
      if (data.alreadyVerified) {
        return {
          providerId: this.id,
          providerName: this.name,
          status: 'already_verified',
          codeSubmitted: safeCode,
          authenticatingEntity: data.manufacturerName || query.manufacturer,
          firstVerifiedAt: data.firstVerifiedAt,
          message:
            data.message ||
            'Warning: Manufacturer records indicate this unique code was already checked previously.',
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }

      return {
        providerId: this.id,
        providerName: this.name,
        status: data.authenticated ? 'authenticated' : 'invalid_code',
        codeSubmitted: safeCode,
        authenticatingEntity: data.manufacturerName || query.manufacturer,
        message:
          data.message ||
          (data.authenticated
            ? 'Authorized brand owner confirmed this unique pack code.'
            : 'Code was not recognized by the brand-owner verification service.'),
        checkedAt,
        latencyMs: Date.now() - startTime,
      };
    } catch (err: unknown) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unavailable',
        codeSubmitted: safeCode,
        message:
          (err as Error)?.name === 'AbortError'
            ? 'Manufacturer verification request timed out.'
            : 'Manufacturer verification service could not be reached.',
        checkedAt,
        latencyMs: Date.now() - startTime,
      };
    }
  }
}
