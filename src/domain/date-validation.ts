/**
 * ============================================================
 * TRUELABEL DOMAIN: DATE VALIDATION
 * Pure TypeScript date parsing, expiry check, and ambiguity flags.
 * Authoritative reference time: Server UTC.
 * Display time: Africa/Lagos.
 * ============================================================
 */

export type DateFormatPreference = 'DDMMYY' | 'YYMMDD' | 'DDMMYYYY' | 'YYYYMMDD';

export interface DateReadingCandidate {
  format: DateFormatPreference;
  label: string;
  date: Date;
  isInLikelyWindow: boolean;
}

export interface ParsedPackDate {
  date: Date | null;
  isMonthOnly: boolean;
  isAmbiguous: boolean;
  chosenFormat?: DateFormatPreference;
  recommendedFormat?: DateFormatPreference;
  recommendedLabel?: string;
  ambiguityQuestion?: string;
  alternativeReadings?: DateReadingCandidate[];
}

export interface DateValidationResult {
  isExpired: boolean;
  isFutureMfg: boolean;
  isDateInconsistent: boolean;
  isAmbiguous: boolean;
  expiryDateParsed: Date | null;
  mfgDateParsed: Date | null;
  flags: ('DATE_ISSUE' | 'EXPIRED_PRODUCT')[];
  humanReadableExpiry: string;
  serverReferenceDateIso: string;
  ambiguityQuestion?: string;
  recommendedFormat?: DateFormatPreference;
  recommendedLabel?: string;
  alternativeReadings?: DateReadingCandidate[];
}

const MONTH_MAP: Record<string, number> = {
  JAN: 1,
  JANUARY: 1,
  FEB: 2,
  FEBRUARY: 2,
  MAR: 3,
  MARCH: 3,
  APR: 4,
  APRIL: 4,
  MAY: 5,
  JUN: 6,
  JUNE: 6,
  JUL: 7,
  JULY: 7,
  AUG: 8,
  AUGUST: 8,
  SEP: 9,
  SEPT: 9,
  SEPTEMBER: 9,
  OCT: 10,
  OCTOBER: 10,
  NOV: 11,
  NOVEMBER: 11,
  DEC: 12,
  DECEMBER: 12,
};

const MIN_VALID_YEAR = 2000;
const MAX_VALID_YEAR = 2100;

function isValidYear(year: number): boolean {
  return Number.isInteger(year) && year >= MIN_VALID_YEAR && year <= MAX_VALID_YEAR;
}

function buildValidatedUtcEndOfDay(year: number, month: number, day: number): Date | null {
  if (!isValidYear(year) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day, 23, 59, 59));
  if (
    isNaN(d.getTime()) ||
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d;
}

function buildValidatedEndOfMonth(year: number, month: number): Date | null {
  if (!isValidYear(year) || month < 1 || month > 12) {
    return null;
  }
  const d = new Date(Date.UTC(year, month, 0, 23, 59, 59));
  if (isNaN(d.getTime()) || d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1) {
    return null;
  }
  return d;
}

function formatDayMonthYear(date: Date, isMonthOnly = false): string {
  return date.toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: isMonthOnly ? undefined : 'numeric',
  });
}

function isWithinLikelyProductWindow(date: Date, referenceNow: Date): boolean {
  const minTime = Date.UTC(
    referenceNow.getUTCFullYear() - 5,
    referenceNow.getUTCMonth(),
    referenceNow.getUTCDate()
  );
  const maxTime = Date.UTC(
    referenceNow.getUTCFullYear() + 10,
    referenceNow.getUTCMonth(),
    referenceNow.getUTCDate(),
    23,
    59,
    59
  );
  const ts = date.getTime();
  return ts >= minTime && ts <= maxTime;
}

/**
 * Parses printed pack dates across explicit, deterministic formats ONLY.
 * Never falls back to JavaScript Date.parse().
 * Rejects any year outside 2000..2100.
 */
export function parsePackDate(
  rawDate: string | undefined,
  options?: {
    referenceNow?: Date;
    dateFormatPreference?: DateFormatPreference;
  }
): ParsedPackDate {
  if (!rawDate || !rawDate.trim()) {
    return { date: null, isMonthOnly: false, isAmbiguous: false };
  }

  const refNow = options?.referenceNow || new Date();
  const pref = options?.dateFormatPreference;

  // Strip common pack prefixes like EXP:, BB:, BEST BEFORE:
  const clean = rawDate
    .trim()
    .toUpperCase()
    .replace(/^(EXP(?:IRY)?(?:\s*DATE)?|BB|BEST\s*BEFORE)\s*[:\-]?\s*/i, '')
    .trim();

  if (!clean) {
    return { date: null, isMonthOnly: false, isAmbiguous: false };
  }

  // 1. MM/YYYY or MM-YYYY or MM.YYYY
  const monthYearMatch = clean.match(/^(\d{1,2})[\/\-.](\d{4})$/);
  if (monthYearMatch) {
    const month = parseInt(monthYearMatch[1] ?? '0', 10);
    const year = parseInt(monthYearMatch[2] ?? '0', 10);
    const endOfMonth = buildValidatedEndOfMonth(year, month);
    if (endOfMonth) {
      return { date: endOfMonth, isMonthOnly: true, isAmbiguous: false };
    }
    return { date: null, isMonthOnly: false, isAmbiguous: true };
  }

  // 2. MM/YY or MM-YY or MM.YY (e.g. 01/27, 11/26)
  const monthShortYearMatch = clean.match(/^(\d{1,2})[\/\-.](\d{2})$/);
  if (monthShortYearMatch) {
    const month = parseInt(monthShortYearMatch[1] ?? '0', 10);
    const shortYear = parseInt(monthShortYearMatch[2] ?? '0', 10);
    const endOfMonth = buildValidatedEndOfMonth(2000 + shortYear, month);
    if (endOfMonth) {
      return { date: endOfMonth, isMonthOnly: true, isAmbiguous: false };
    }
    return { date: null, isMonthOnly: false, isAmbiguous: true };
  }

  // 3. YYYY-MM-DD (or YYYY/MM/DD or YYYY.MM.DD)
  const isoMatch = clean.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1] ?? '0', 10);
    const month = parseInt(isoMatch[2] ?? '0', 10);
    const day = parseInt(isoMatch[3] ?? '0', 10);
    const d = buildValidatedUtcEndOfDay(year, month, day);
    if (d) {
      return { date: d, isMonthOnly: false, isAmbiguous: false };
    }
    return { date: null, isMonthOnly: false, isAmbiguous: true };
  }

  // 4. DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
  const dmyMatch = clean.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1] ?? '0', 10);
    const month = parseInt(dmyMatch[2] ?? '0', 10);
    const year = parseInt(dmyMatch[3] ?? '0', 10);
    const d = buildValidatedUtcEndOfDay(year, month, day);
    if (!d) {
      return { date: null, isMonthOnly: false, isAmbiguous: true };
    }
    const isAmbiguous = day <= 12 && month <= 12 && day !== month;
    return { date: d, isMonthOnly: false, isAmbiguous };
  }

  // 5. Month names: DD MMM YYYY / DD MMM YY (e.g. "13 Oct 2026", "13-OCT-2026")
  const dMonYMatch = clean.match(/^(\d{1,2})[\s\-.]+([A-Z]+)[\s\-.,]+(\d{2}|\d{4})$/);
  if (dMonYMatch) {
    const day = parseInt(dMonYMatch[1] ?? '0', 10);
    const month = MONTH_MAP[dMonYMatch[2] ?? ''] ?? 0;
    const yrRaw = parseInt(dMonYMatch[3] ?? '0', 10);
    const year = (dMonYMatch[3]?.length ?? 0) === 2 ? 2000 + yrRaw : yrRaw;
    const d = buildValidatedUtcEndOfDay(year, month, day);
    if (d) {
      return { date: d, isMonthOnly: false, isAmbiguous: false };
    }
    return { date: null, isMonthOnly: false, isAmbiguous: true };
  }

  // 6. Month names: MMM YYYY or MMM YY (e.g. "OCT 2026", "Nov 26")
  const monYMatch = clean.match(/^([A-Z]+)[\s\-.,]+(\d{2}|\d{4})$/);
  if (monYMatch) {
    const month = MONTH_MAP[monYMatch[1] ?? ''] ?? 0;
    const yrRaw = parseInt(monYMatch[2] ?? '0', 10);
    const year = (monYMatch[2]?.length ?? 0) === 2 ? 2000 + yrRaw : yrRaw;
    const endOfMonth = buildValidatedEndOfMonth(year, month);
    if (endOfMonth) {
      return { date: endOfMonth, isMonthOnly: true, isAmbiguous: false };
    }
    return { date: null, isMonthOnly: false, isAmbiguous: true };
  }

  // 7. Bare 4 digits: MMYY (e.g. "0127" -> Jan 2027)
  if (/^\d{4}$/.test(clean)) {
    const month = parseInt(clean.slice(0, 2), 10);
    const year = 2000 + parseInt(clean.slice(2, 4), 10);
    const endOfMonth = buildValidatedEndOfMonth(year, month);
    if (endOfMonth) {
      return { date: endOfMonth, isMonthOnly: true, isAmbiguous: false };
    }
    return { date: null, isMonthOnly: false, isAmbiguous: true };
  }

  // 8. Bare 6 digits: DDMMYY vs YYMMDD (e.g. "131026" -> "13 Oct 2026" or "26 Oct 2013")
  if (/^\d{6}$/.test(clean)) {
    const p1 = parseInt(clean.slice(0, 2), 10);
    const p2 = parseInt(clean.slice(2, 4), 10);
    const p3 = parseInt(clean.slice(4, 6), 10);

    const ddmmyyDate = buildValidatedUtcEndOfDay(2000 + p3, p2, p1);
    const yymmddDate = buildValidatedUtcEndOfDay(2000 + p1, p2, p3);

    const candidates: DateReadingCandidate[] = [];
    if (ddmmyyDate) {
      candidates.push({
        format: 'DDMMYY',
        label: formatDayMonthYear(ddmmyyDate),
        date: ddmmyyDate,
        isInLikelyWindow: isWithinLikelyProductWindow(ddmmyyDate, refNow),
      });
    }
    if (yymmddDate && (!ddmmyyDate || yymmddDate.getTime() !== ddmmyyDate.getTime())) {
      candidates.push({
        format: 'YYMMDD',
        label: formatDayMonthYear(yymmddDate),
        date: yymmddDate,
        isInLikelyWindow: isWithinLikelyProductWindow(yymmddDate, refNow),
      });
    }

    if (candidates.length === 0) {
      return { date: null, isMonthOnly: false, isAmbiguous: true };
    }

    if (candidates.length === 1) {
      return {
        date: candidates[0]!.date,
        isMonthOnly: false,
        isAmbiguous: false,
        chosenFormat: candidates[0]!.format,
      };
    }

    if (pref === 'DDMMYY' || pref === 'YYMMDD') {
      const picked = candidates.find((c) => c.format === pref);
      if (picked) {
        return {
          date: picked.date,
          isMonthOnly: false,
          isAmbiguous: false,
          chosenFormat: picked.format,
          alternativeReadings: candidates,
        };
      }
    }

    // Both readings are valid: ask user to choose, pre-selecting the reading inside [today-5y, today+10y]
    const recommended = candidates.find((c) => c.isInLikelyWindow) || candidates[0]!;
    return {
      date: null,
      isMonthOnly: false,
      isAmbiguous: true,
      recommendedFormat: recommended.format,
      recommendedLabel: recommended.label,
      ambiguityQuestion: `${candidates[0]!.label} or ${candidates[1]!.label}?`,
      alternativeReadings: candidates,
    };
  }

  // 9. Bare 8 digits: DDMMYYYY vs YYYYMMDD
  if (/^\d{8}$/.test(clean)) {
    const dmyDate = buildValidatedUtcEndOfDay(
      parseInt(clean.slice(4, 8), 10),
      parseInt(clean.slice(2, 4), 10),
      parseInt(clean.slice(0, 2), 10)
    );
    const ymdDate = buildValidatedUtcEndOfDay(
      parseInt(clean.slice(0, 4), 10),
      parseInt(clean.slice(4, 6), 10),
      parseInt(clean.slice(6, 8), 10)
    );

    const candidates: DateReadingCandidate[] = [];
    if (dmyDate) {
      candidates.push({
        format: 'DDMMYYYY',
        label: formatDayMonthYear(dmyDate),
        date: dmyDate,
        isInLikelyWindow: isWithinLikelyProductWindow(dmyDate, refNow),
      });
    }
    if (ymdDate && (!dmyDate || ymdDate.getTime() !== dmyDate.getTime())) {
      candidates.push({
        format: 'YYYYMMDD',
        label: formatDayMonthYear(ymdDate),
        date: ymdDate,
        isInLikelyWindow: isWithinLikelyProductWindow(ymdDate, refNow),
      });
    }

    if (candidates.length === 0) {
      return { date: null, isMonthOnly: false, isAmbiguous: true };
    }
    if (candidates.length === 1) {
      return {
        date: candidates[0]!.date,
        isMonthOnly: false,
        isAmbiguous: false,
        chosenFormat: candidates[0]!.format,
      };
    }

    if (pref === 'DDMMYYYY' || pref === 'YYYYMMDD') {
      const picked = candidates.find((c) => c.format === pref);
      if (picked) {
        return {
          date: picked.date,
          isMonthOnly: false,
          isAmbiguous: false,
          chosenFormat: picked.format,
          alternativeReadings: candidates,
        };
      }
    }

    const recommended = candidates.find((c) => c.isInLikelyWindow) || candidates[0]!;
    return {
      date: null,
      isMonthOnly: false,
      isAmbiguous: true,
      recommendedFormat: recommended.format,
      recommendedLabel: recommended.label,
      ambiguityQuestion: `${candidates[0]!.label} or ${candidates[1]!.label}?`,
      alternativeReadings: candidates,
    };
  }

  // Reject any unrecognized or garbage input cleanly without calling Date.parse
  return { date: null, isMonthOnly: false, isAmbiguous: true };
}

/**
 * Evaluates date status against authoritative server UTC time.
 */
export function evaluateDateStatus(
  expiryStr?: string,
  mfgStr?: string,
  referenceNow?: Date,
  options?: { expiryFormatPreference?: DateFormatPreference }
): DateValidationResult {
  const now = referenceNow || new Date();
  const flags: ('DATE_ISSUE' | 'EXPIRED_PRODUCT')[] = [];

  const expiryParsed = parsePackDate(expiryStr, {
    referenceNow: now,
    dateFormatPreference: options?.expiryFormatPreference,
  });
  const mfgParsed = parsePackDate(mfgStr, { referenceNow: now });

  let isExpired = false;
  let isFutureMfg = false;
  let isDateInconsistent = false;
  const isAmbiguous = expiryParsed.isAmbiguous || mfgParsed.isAmbiguous;

  if (isAmbiguous) {
    flags.push('DATE_ISSUE');
  }

  // Check expiry against authoritative server UTC time
  if (expiryParsed.date) {
    if (expiryParsed.date.getTime() < now.getTime()) {
      isExpired = true;
      flags.push('EXPIRED_PRODUCT');
    }
  }

  // Check manufacturing date
  if (mfgParsed.date) {
    if (mfgParsed.date.getTime() > now.getTime()) {
      isFutureMfg = true;
      flags.push('DATE_ISSUE');
    }
    if (expiryParsed.date && mfgParsed.date.getTime() > expiryParsed.date.getTime()) {
      isDateInconsistent = true;
      flags.push('DATE_ISSUE');
    }
  }

  let humanReadable = 'Not specified';
  if (expiryParsed.date) {
    humanReadable = expiryParsed.date.toLocaleDateString('en-GB', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'short',
      day: expiryParsed.isMonthOnly ? undefined : 'numeric',
    });
  } else if (expiryParsed.recommendedLabel) {
    humanReadable = expiryParsed.recommendedLabel;
  }

  return {
    isExpired,
    isFutureMfg,
    isDateInconsistent,
    isAmbiguous,
    expiryDateParsed: expiryParsed.date,
    mfgDateParsed: mfgParsed.date,
    flags,
    humanReadableExpiry: humanReadable,
    serverReferenceDateIso: now.toISOString(),
    ambiguityQuestion: expiryParsed.ambiguityQuestion,
    recommendedFormat: expiryParsed.recommendedFormat,
    recommendedLabel: expiryParsed.recommendedLabel,
    alternativeReadings: expiryParsed.alternativeReadings,
  };
}
