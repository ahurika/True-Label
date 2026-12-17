import { ProductCategory } from '@/domain/types';
import type { OfficialCheckInput } from '@/domain/official-check';
import { CombinedVerdictResult } from '@/domain/verdict-engine';

export interface PackSessionData {
  scanId?: string;
  capturedPreviewUrl: string | null;
  additionalImages: string[]; // up to 3 images (front, back, batch)
  registrationNumber: string;
  brand: string;
  productName: string;
  manufacturer: string;
  applicant?: string;
  countryOfManufacture?: string;
  batchNumber: string;
  manufactureDate?: string;
  expiryDate: string;
  expiryFormatPreference?: import('@/domain/date-validation').DateFormatPreference;
  category: ProductCategory;
  medicineStrength: string;
  dosageForm?: string;
  activeIngredients: string;
  directions: string;
  isNumberConfirmed: boolean;
  isIdentityConfirmed: boolean;
  isStrengthConfirmed: boolean;
  isManuallyEntered?: boolean;
  barcodeData?: string;
  serialNumber?: string;
  parsedGtin?: string;
  parsedBatch?: string;
  parsedExpiry?: string;
  parsedSerial?: string;
  ocrConfidence?: number;
  officialCheck?: OfficialCheckInput | null;
  verdictResult: CombinedVerdictResult | null;
  hasActiveScan: boolean;
  lastUpdated: string;
}

const STORAGE_KEY = 'truelabel_active_pack';
let transientImages: Pick<PackSessionData, 'capturedPreviewUrl' | 'additionalImages'> = {
  capturedPreviewUrl: null,
  additionalImages: [],
};

export const EMPTY_PACK_SESSION: PackSessionData = {
  capturedPreviewUrl: null,
  additionalImages: [],
  registrationNumber: '',
  brand: '',
  productName: '',
  manufacturer: '',
  applicant: '',
  countryOfManufacture: '',
  batchNumber: '',
  manufactureDate: '',
  expiryDate: '',
  category: 'other',
  medicineStrength: '',
  dosageForm: '',
  activeIngredients: '',
  directions: '',
  isNumberConfirmed: false,
  isIdentityConfirmed: false,
  isStrengthConfirmed: false,
  isManuallyEntered: false,
  barcodeData: '',
  serialNumber: '',
  parsedGtin: '',
  parsedBatch: '',
  parsedExpiry: '',
  parsedSerial: '',
  ocrConfidence: undefined,
  officialCheck: null,
  verdictResult: null,
  hasActiveScan: false,
  lastUpdated: new Date().toISOString(),
};

/**
 * Reads active pack data from browser sessionStorage.
 * Safe for SSR (returns EMPTY_PACK_SESSION when window is undefined).
 */
export function getPackSession(): PackSessionData {
  if (typeof window === 'undefined') {
    return { ...EMPTY_PACK_SESSION };
  }

  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...EMPTY_PACK_SESSION, ...transientImages };
    }
    const parsed = JSON.parse(raw);
    if (parsed.capturedPreviewUrl || parsed.additionalImages?.length) {
      parsed.capturedPreviewUrl = null;
      parsed.additionalImages = [];
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
    return { ...EMPTY_PACK_SESSION, ...parsed, ...transientImages };
  } catch (e) {
    console.warn('[PackSession] Failed to read from sessionStorage:', e);
    return { ...EMPTY_PACK_SESSION };
  }
}

/**
 * Merges partial data into active pack session and saves to sessionStorage.
 */
export function setPackSession(partial: Partial<PackSessionData>): PackSessionData {
  if (typeof window === 'undefined') {
    return { ...EMPTY_PACK_SESSION, ...partial, hasActiveScan: true };
  }

  try {
    const current = getPackSession();
    const updated: PackSessionData = {
      ...current,
      ...partial,
      hasActiveScan: true,
      lastUpdated: new Date().toISOString(),
    };
    transientImages = {
      capturedPreviewUrl: updated.capturedPreviewUrl,
      additionalImages: updated.additionalImages,
    };
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...updated, capturedPreviewUrl: null, additionalImages: [] })
    );
    return updated;
  } catch (e) {
    console.warn('[PackSession] Failed to save to sessionStorage:', e);
    return { ...EMPTY_PACK_SESSION, ...partial, hasActiveScan: true };
  }
}

/**
 * Resets active pack session back to initial defaults.
 */
export function resetPackSession(): void {
  transientImages = { capturedPreviewUrl: null, additionalImages: [] };
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      console.warn('[PackSession] Failed to clear sessionStorage:', e);
    }
  }
}
