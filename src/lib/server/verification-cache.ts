import { Redis } from '@upstash/redis';
import { createHash } from 'crypto';

/**
 * ============================================================================
 * TRUELABEL SERVER: VERIFICATION CACHE, SSRF GUARD & RATE LIMITER
 * Uses Upstash Redis when configured (UPSTASH_REDIS_REST_URL + TOKEN),
 * with safe in-memory fallback for local development and isolated tests.
 * ============================================================================
 */

const PRIVATE_OR_LOCAL_IP_RE =
  /^(127\.|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|0\.|::1$|fc00:|fd00:|fe80:)/i;

/**
 * Validates that an outbound URL uses strict HTTPS, has no embedded credentials
 * or private/loopback hostnames, and optionally matches an explicit host allowlist.
 * Prevents SSRF and insecure credential transmission.
 */
export function assertSafeExternalUrl(rawUrl: string, allowedHosts?: readonly string[]): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('INVALID_EXTERNAL_URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`INSECURE_PROTOCOL:${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL_USERINFO_FORBIDDEN');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error(`UNAPPROVED_PORT:${parsed.port}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host.endsWith('.')) {
    throw new Error('INVALID_HOSTNAME');
  }
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    PRIVATE_OR_LOCAL_IP_RE.test(host)
  ) {
    throw new Error(`PRIVATE_HOST_FORBIDDEN:${host}`);
  }

  if (allowedHosts && allowedHosts.length > 0) {
    const cleanAllow = allowedHosts.map((h) => h.toLowerCase());
    if (!cleanAllow.includes(host)) {
      throw new Error(`UNAPPROVED_EXTERNAL_HOST:${host}`);
    }
  }

  return parsed;
}

export const CACHE_TTL_SECONDS = {
  /** Positive or expired authoritative registry record: 12 hours */
  REGISTRY_POSITIVE: 12 * 60 * 60,
  /** Negative / not_found lookup: 15 minutes (never cache negative indefinitely) */
  REGISTRY_NEGATIVE: 15 * 60,
  /** Official public alerts feed: 1 hour */
  SAFETY_ALERT: 60 * 60,
} as const;

interface MemoryCacheEntry {
  value: string;
  expiresAt: number;
}

const globalForCache = globalThis as unknown as {
  tlVerificationMemCache?: Map<string, MemoryCacheEntry>;
  tlRateWindow?: Map<string, { count: number; resetAt: number }>;
  tlUpstashClient?: Redis | null;
};

const memCache =
  globalForCache.tlVerificationMemCache ?? new Map<string, MemoryCacheEntry>();
const rateWindowMap =
  globalForCache.tlRateWindow ?? new Map<string, { count: number; resetAt: number }>();

if (process.env.NODE_ENV !== 'production') {
  globalForCache.tlVerificationMemCache = memCache;
  globalForCache.tlRateWindow = rateWindowMap;
}

function getRedisClient(): Redis | null {
  if (globalForCache.tlUpstashClient !== undefined) {
    return globalForCache.tlUpstashClient;
  }

  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (
    !url ||
    !token ||
    url.includes('<endpoint>') ||
    token.includes('<token>') ||
    process.env.NODE_ENV === 'test'
  ) {
    globalForCache.tlUpstashClient = null;
    return null;
  }

  try {
    globalForCache.tlUpstashClient = new Redis({ url, token });
  } catch {
    globalForCache.tlUpstashClient = null;
  }
  return globalForCache.tlUpstashClient;
}

export interface CacheReadResult<T> {
  hit: boolean;
  value?: T;
  expiresAt?: string;
  persistent?: boolean;
}

export async function getCachedVerification<T>(key: string): Promise<CacheReadResult<T>> {
  const redis = getRedisClient();

  if (redis) {
    try {
      const raw = await redis.get<{ value: T; expiresAt: string }>(key);
      if (raw && raw.value !== undefined) {
        return { hit: true, value: raw.value, expiresAt: raw.expiresAt, persistent: true };
      }
    } catch {
      // Fall through cleanly to memory cache
    }
  }

  const entry = memCache.get(key);
  if (!entry) return { hit: false };
  if (Date.now() > entry.expiresAt) {
    memCache.delete(key);
    return { hit: false };
  }

  try {
    return {
      hit: true,
      value: JSON.parse(entry.value) as T,
      expiresAt: new Date(entry.expiresAt).toISOString(),
      persistent: false,
    };
  } catch {
    memCache.delete(key);
    return { hit: false };
  }
}

export async function setCachedVerification<T>(
  key: string,
  value: T,
  ttlSeconds: number
): Promise<boolean> {
  if (ttlSeconds <= 0) return false;

  const expiresAtIso = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const redis = getRedisClient();

  if (redis) {
    try {
      await redis.set(key, { value, expiresAt: expiresAtIso }, { ex: ttlSeconds });
      return true;
    } catch {
      // Fall through cleanly to memory cache
    }
  }

  // Bound in-memory cache to 500 entries
  if (memCache.size >= 500) {
    const firstKey = memCache.keys().next().value;
    if (firstKey) memCache.delete(firstKey);
  }

  memCache.set(key, {
    value: JSON.stringify(value),
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
  return false;
}

export async function deleteCachedVerification(key: string): Promise<void> {
  memCache.delete(key);
  const redis = getRedisClient();
  if (redis) {
    await redis.del(key).catch(() => undefined);
  }
}

/**
 * Clears in-memory cache & rate limits (strictly for deterministic unit tests).
 */
export function clearVerificationCacheForTests(): void {
  memCache.clear();
  rateWindowMap.clear();
}

/**
 * Sliding-window outbound rate limiter per external source to avoid overloading
 * public government websites.
 */
export async function checkSourceRateLimit(
  sourceKey: string,
  maxRequestsPerMinute = 20
): Promise<{ allowed: boolean; remaining: number }> {
  const windowMs = 60_000;
  const now = Date.now();
  const redis = getRedisClient();

  if (redis) {
    try {
      const bucketKey = `tl:ratelimit:${sourceKey}:${Math.floor(now / windowMs)}`;
      const count = await redis.incr(bucketKey);
      if (count === 1) {
        await redis.expire(bucketKey, 65);
      }
      return {
        allowed: count <= maxRequestsPerMinute,
        remaining: Math.max(0, maxRequestsPerMinute - count),
      };
    } catch {
      // Fallback to in-memory limiter
    }
  }

  const current = rateWindowMap.get(sourceKey);
  if (!current || now > current.resetAt) {
    rateWindowMap.set(sourceKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxRequestsPerMinute - 1 };
  }

  current.count += 1;
  return {
    allowed: current.count <= maxRequestsPerMinute,
    remaining: Math.max(0, maxRequestsPerMinute - current.count),
  };
}

/**
 * Sliding-window client IP rate limiter (30 requests/minute per IP by default)
 * shared across Vercel serverless functions via Upstash Redis.
 */
export async function checkClientRateLimit(
  clientIdentifier: string,
  maxRequestsPerMinute = 30
): Promise<{ allowed: boolean; remaining: number }> {
  const hashed = createHash('sha256')
    .update(clientIdentifier.trim() || 'anonymous')
    .digest('hex')
    .slice(0, 16);
  return checkSourceRateLimit(`client:${hashed}`, maxRequestsPerMinute);
}

/**
 * Bounded fetch helper with HTTPS/SSRF validation, redirect disabling,
 * timeout, and max 1 retry on transient 5xx/network errors.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options?: { timeoutMs?: number; maxRetries?: number; allowedHosts?: readonly string[] }
): Promise<Response> {
  assertSafeExternalUrl(url, options?.allowedHosts);

  const timeoutMs = options?.timeoutMs ?? 5000;
  const maxRetries = options?.maxRetries ?? 1;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        redirect: 'error',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status >= 500 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('External request failed');
}
