import { describe, it, expect } from 'vitest';
import {
  OFFICIAL_SOURCES,
  OfficialSourceEntry,
  getVerifiedOfficialSources,
  getOfficialRegisterForCategory,
  doesRegisterMatchCategory,
} from '../officialSources';

describe('Official Source Registry (src/data/officialSources.ts)', () => {
  it('excludes unverified entries (missing, null, or invalid verifiedAt) from rendering', () => {
    const mixed: OfficialSourceEntry[] = [
      ...OFFICIAL_SOURCES,
      {
        id: 'napams',
        name: 'Unverified Draft Portal',
        shortLabel: 'Draft',
        url: 'https://registration.nafdac.gov.ng/',
        description: 'Missing verifiedAt',
        categories: ['food'],
        verifiedAt: null,
        registerCoverageConfirmedByCategory: { food: true },
      },
      {
        id: 'greenbook',
        name: 'Blank Date Portal',
        shortLabel: 'Blank',
        url: 'https://greenbook.nafdac.gov.ng/',
        description: 'Empty string verifiedAt',
        categories: ['medicine'],
        verifiedAt: '   ',
        registerCoverageConfirmedByCategory: { medicine: true },
      },
      {
        id: 'greenbook',
        name: 'Bad Date Portal',
        shortLabel: 'Bad',
        url: 'https://greenbook.nafdac.gov.ng/',
        description: 'Invalid date verifiedAt',
        categories: ['medicine'],
        verifiedAt: 'not-a-date',
        registerCoverageConfirmedByCategory: { medicine: true },
      },
    ];

    const filtered = getVerifiedOfficialSources(mixed);
    expect(filtered).toHaveLength(OFFICIAL_SOURCES.length);
    expect(filtered.every((s) => Boolean(s.verifiedAt))).toBe(true);
    expect(filtered.some((s) => s.name === 'Unverified Draft Portal')).toBe(false);
    expect(filtered.some((s) => s.name === 'Blank Date Portal')).toBe(false);
    expect(filtered.some((s) => s.name === 'Bad Date Portal')).toBe(false);
  });

  it('contains only nafdac.gov.ng domains and verified entries in OFFICIAL_SOURCES', () => {
    const verified = getVerifiedOfficialSources();
    expect(verified.length).toBe(OFFICIAL_SOURCES.length);
    for (const src of verified) {
      const host = new URL(src.url).hostname.toLowerCase();
      expect(host === 'nafdac.gov.ng' || host.endsWith('.nafdac.gov.ng')).toBe(true);
    }
  });

  it('enforces category-specific register routing and registerCoverageConfirmed guardrails', () => {
    expect(getOfficialRegisterForCategory('food')?.expectedRegister).toBe('napams');
    expect(getOfficialRegisterForCategory('food')?.registerCoverageConfirmed).toBe(true);
    expect(getOfficialRegisterForCategory('beverage')?.registerCoverageConfirmed).toBe(true);
    expect(getOfficialRegisterForCategory('water')?.registerCoverageConfirmed).toBe(true);

    expect(getOfficialRegisterForCategory('medicine')?.expectedRegister).toBe('greenbook');
    expect(getOfficialRegisterForCategory('medicine')?.registerCoverageConfirmed).toBe(true);

    expect(getOfficialRegisterForCategory('cosmetic')?.registerCoverageConfirmed).toBe(false);
    expect(getOfficialRegisterForCategory('toothpaste')?.registerCoverageConfirmed).toBe(false);
    expect(getOfficialRegisterForCategory('household')?.registerCoverageConfirmed).toBe(false);
    expect(getOfficialRegisterForCategory('other')?.registerCoverageConfirmed).toBe(false);

    expect(doesRegisterMatchCategory('napams', 'food')).toBe(true);
    expect(doesRegisterMatchCategory('greenbook', 'food')).toBe(false);
    expect(doesRegisterMatchCategory('greenbook', 'medicine')).toBe(true);
    expect(doesRegisterMatchCategory('napams', 'medicine')).toBe(false);
  });
});
