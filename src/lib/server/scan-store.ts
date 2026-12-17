import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { ConfirmedPackInput, ProductCategory } from '@/domain/types';
import { CombinedVerdictResult } from '@/domain/verdict-engine';
import { prisma, isDatabaseConfigured } from '@/lib/db';
import {
  deleteCachedVerification,
  getCachedVerification,
  setCachedVerification,
} from './verification-cache';

export interface EphemeralScan {
  id: string;
  createdAt: number;
  expiresAt: number; // 30-minute TTL
  consentGranted: boolean;
  status: 'pending' | 'extracting' | 'extracted' | 'confirmed' | 'verified' | 'failed';
  extractedData?: {
    category?: ProductCategory;
    brandName?: string;
    productName?: string;
    registrationNumber?: string;
    manufacturer?: string;
    batchNumber?: string;
    manufactureDate?: string;
    expiryDate?: string;
    netContent?: string;
    ingredientsText?: string;
    activeIngredients?: string;
    strength?: string;
    dosageForm?: string;
    printedDirections?: string;
    confidenceScore?: number;
    rawTextExcerpt?: string;
  };
  confirmedInput?: ConfirmedPackInput;
  verdictResult?: CombinedVerdictResult;
  errorMessage?: string;
}

const SCAN_TTL_MS = 30 * 60 * 1000;
const SCAN_CACHE_TTL_SECONDS = 30 * 60;
const MEM_MAX = 200;

const globalForScans = globalThis as unknown as {
  tlScanMem?: Map<string, EphemeralScan>;
};
const mem = globalForScans.tlScanMem ?? new Map<string, EphemeralScan>();
if (process.env.NODE_ENV !== 'production') globalForScans.tlScanMem = mem;

function key(id: string) { return `tl:scan:${id}`; }
function nowMs() { return Date.now(); }

function pruneMem() {
  const n = nowMs();
  for (const [id, scan] of mem.entries()) if (n > scan.expiresAt) mem.delete(id);
  while (mem.size > MEM_MAX) {
    const first = mem.keys().next().value;
    if (!first) break;
    mem.delete(first);
  }
}

async function cacheSet(scan: EphemeralScan) {
  pruneMem();
  let databaseSaved = false;
  if (isDatabaseConfigured()) {
    try {
      await dbSave(scan);
      databaseSaved = true;
    } catch {
      // Upstash may still hold the short-lived scan state.
    }
  }
  const redisSaved = await setCachedVerification(key(scan.id), scan, SCAN_CACHE_TTL_SECONDS);
  if (process.env.NODE_ENV !== 'production') mem.set(scan.id, scan);
  if (process.env.NODE_ENV === 'production' && !databaseSaved && !redisSaved) {
    throw new Error('SCAN_STORAGE_UNAVAILABLE');
  }
}

async function cacheGet(id: string): Promise<EphemeralScan | null> {
  pruneMem();
  if (process.env.NODE_ENV !== 'production') {
    const local = mem.get(id);
    if (local) {
      if (nowMs() > local.expiresAt) { mem.delete(id); return null; }
      return local;
    }
  }
  const cached = await getCachedVerification<EphemeralScan>(key(id));
  if (!cached.hit || !cached.value || (process.env.NODE_ENV === 'production' && !cached.persistent)) {
    return null;
  }
  if (nowMs() > cached.value.expiresAt) return null;
  if (process.env.NODE_ENV !== 'production') mem.set(id, cached.value);
  return cached.value;
}

async function dbGet(id: string): Promise<EphemeralScan | null> {
  if (!isDatabaseConfigured()) return null;
  const row = await prisma.scanSession.findUnique({ where: { id } });
  if (!row) return null;
  if (nowMs() > row.expiresAt.getTime()) {
    await prisma.scanSession.delete({ where: { id } }).catch(() => undefined);
    return null;
  }
  const scan = row.state as unknown as EphemeralScan;
  return scan && scan.id ? scan : null;
}

async function dbSave(scan: EphemeralScan) {
  if (!isDatabaseConfigured()) return;
  await prisma.scanSession.upsert({
    where: { id: scan.id },
    create: {
      id: scan.id,
      status: scan.status,
      consentGranted: scan.consentGranted,
      state: scan as unknown as Prisma.InputJsonValue,
      expiresAt: new Date(scan.expiresAt),
    },
    update: {
      status: scan.status,
      consentGranted: scan.consentGranted,
      state: scan as unknown as Prisma.InputJsonValue,
      expiresAt: new Date(scan.expiresAt),
    },
  });
}

export async function createScanRecord(consentGranted: boolean = true): Promise<EphemeralScan> {
  const id = `scan_${crypto.randomUUID().replace(/-/g, '')}`;
  const now = nowMs();
  const scan: EphemeralScan = {
    id,
    createdAt: now,
    expiresAt: now + SCAN_TTL_MS,
    consentGranted,
    status: 'pending',
  };
  await cacheSet(scan);
  return scan;
}

export async function getScanRecord(id: string): Promise<EphemeralScan | null> {
  const cached = await cacheGet(id);
  if (cached) return cached;
  const db = await dbGet(id);
  if (db) {
    await cacheSet(db);
    return db;
  }
  return null;
}

export async function setScanExtractedData(
  id: string,
  data: EphemeralScan['extractedData']
): Promise<EphemeralScan | null> {
  const scan = await getScanRecord(id);
  if (!scan) return null;
  scan.extractedData = data;
  scan.status = 'extracted';
  await cacheSet(scan);
  return scan;
}

export async function setScanConfirmedData(
  id: string,
  confirmedInput: ConfirmedPackInput
): Promise<EphemeralScan | null> {
  const scan = await getScanRecord(id);
  if (!scan) return null;
  scan.confirmedInput = confirmedInput;
  scan.status = 'confirmed';
  await cacheSet(scan);
  return scan;
}

export async function setScanVerdictResult(
  id: string,
  verdictResult: CombinedVerdictResult
): Promise<EphemeralScan | null> {
  const scan = await getScanRecord(id);
  if (!scan) return null;
  scan.verdictResult = verdictResult;
  scan.status = 'verified';
  await cacheSet(scan);
  return scan;
}

export async function deleteScanRecord(id: string): Promise<boolean> {
  mem.delete(id);
  await deleteCachedVerification(key(id));
  if (isDatabaseConfigured()) {
    await prisma.scanSession.deleteMany({ where: { id } }).catch(() => undefined);
  }
  return true;
}

export async function cleanExpiredScans(): Promise<void> {
  pruneMem();
  if (isDatabaseConfigured()) {
    await prisma.scanSession.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => undefined);
  }
}
