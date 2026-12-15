import { describe, it, expect } from 'vitest';
import { evaluateDateStatus, parsePackDate } from '../date-validation';

describe('Date Validation — Strict Formats, 6-Digit Ambiguity & Year Bounds (2000..2100)', () => {
  const DEC_15_2026 = new Date('2026-12-15T12:00:00Z');

  it('treats bare 6-digit 131026 on 15 Dec 2026 as ambiguous, pre-selecting DDMMYY (13 Oct 2026)', () => {
    const parsed = parsePackDate('131026', { referenceNow: DEC_15_2026 });

    expect(parsed.isAmbiguous).toBe(true);
    expect(parsed.date).toBeNull();
    expect(parsed.ambiguityQuestion).toBe('13 Oct 2026 or 26 Oct 2013?');
    expect(parsed.recommendedFormat).toBe('DDMMYY');
    expect(parsed.recommendedLabel).toBe('13 Oct 2026');
    expect(parsed.alternativeReadings).toHaveLength(2);
    expect(parsed.alternativeReadings?.[0]?.isInLikelyWindow).toBe(true);
    expect(parsed.alternativeReadings?.[1]?.isInLikelyWindow).toBe(false);

    const status = evaluateDateStatus('131026', undefined, DEC_15_2026);
    expect(status.isAmbiguous).toBe(true);
    expect(status.flags).toContain('DATE_ISSUE');
    expect(status.serverReferenceDateIso).toBe('2026-12-15T12:00:00.000Z');
  });

  it('evaluates 131026 chosen as DDMMYY on 15 Dec 2026 as expired (13 Oct 2026)', () => {
    const status = evaluateDateStatus('131026', undefined, DEC_15_2026, {
      expiryFormatPreference: 'DDMMYY',
    });

    expect(status.isAmbiguous).toBe(false);
    expect(status.isExpired).toBe(true);
    expect(status.flags).toContain('EXPIRED_PRODUCT');
    expect(status.expiryDateParsed?.getUTCFullYear()).toBe(2026);
    expect(status.expiryDateParsed?.getUTCMonth()).toBe(9);
    expect(status.expiryDateParsed?.getUTCDate()).toBe(13);
    expect(status.humanReadableExpiry).toBe('13 Oct 2026');
  });

  it('evaluates 131026 chosen as YYMMDD on 15 Dec 2026 as 26 Oct 2013 (expired)', () => {
    const status = evaluateDateStatus('131026', undefined, DEC_15_2026, {
      expiryFormatPreference: 'YYMMDD',
    });

    expect(status.isAmbiguous).toBe(false);
    expect(status.isExpired).toBe(true);
    expect(status.expiryDateParsed?.getUTCFullYear()).toBe(2013);
    expect(status.expiryDateParsed?.getUTCMonth()).toBe(9);
    expect(status.expiryDateParsed?.getUTCDate()).toBe(26);
  });

  it('parses 0127 and 01/27 as end of January 2027 (month-only dates expire at month end)', () => {
    const bare = evaluateDateStatus('0127', undefined, new Date('2027-01-31T12:00:00Z'));
    expect(bare.isAmbiguous).toBe(false);
    expect(bare.isExpired).toBe(false);
    expect(bare.expiryDateParsed?.getUTCFullYear()).toBe(2027);
    expect(bare.expiryDateParsed?.getUTCMonth()).toBe(0);
    expect(bare.expiryDateParsed?.getUTCDate()).toBe(31);

    const slashed = evaluateDateStatus('01/27', undefined, new Date('2027-02-01T00:00:01Z'));
    expect(slashed.isAmbiguous).toBe(false);
    expect(slashed.isExpired).toBe(true);
  });

  it('parses explicit separated and month-name formats accurately', () => {
    const dmy = evaluateDateStatus('13/10/2026', undefined, DEC_15_2026);
    expect(dmy.isAmbiguous).toBe(false);
    expect(dmy.isExpired).toBe(true);
    expect(dmy.expiryDateParsed?.getUTCFullYear()).toBe(2026);

    const dot = parsePackDate('13.10.2026');
    expect(dot.date?.getUTCFullYear()).toBe(2026);
    expect(dot.isAmbiguous).toBe(false);

    const endOfYear = evaluateDateStatus('31/12/2026', undefined, DEC_15_2026);
    expect(endOfYear.isAmbiguous).toBe(false);
    expect(endOfYear.isExpired).toBe(false);

    const iso = evaluateDateStatus('2026-10-13', undefined, DEC_15_2026);
    expect(iso.isAmbiguous).toBe(false);
    expect(iso.isExpired).toBe(true);

    const monthName = evaluateDateStatus('OCT 2026', undefined, DEC_15_2026);
    expect(monthName.isAmbiguous).toBe(false);
    expect(monthName.isExpired).toBe(true);
    expect(monthName.expiryDateParsed?.getUTCDate()).toBe(31);

    const dayMonthName = evaluateDateStatus('13 Oct 2026', undefined, DEC_15_2026);
    expect(dayMonthName.isAmbiguous).toBe(false);
    expect(dayMonthName.isExpired).toBe(true);
    expect(dayMonthName.expiryDateParsed?.getUTCDate()).toBe(13);
  });

  it('rejects garbage strings and any year outside 2000..2100 (never returns year > 2100)', () => {
    const badInputs = ['abc', '999999', '1310260', '1999-12-31', '2101-01-01', '31/02/2026', 'NOT A DATE'];
    for (const raw of badInputs) {
      const p = parsePackDate(raw, { referenceNow: DEC_15_2026 });
      expect(p.date).toBeNull();
      expect(p.isAmbiguous).toBe(true);
      if (p.date) {
        expect((p.date as Date).getUTCFullYear()).toBeLessThanOrEqual(2100);
      }
    }
  });
});
