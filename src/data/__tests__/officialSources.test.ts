import { describe, it, expect } from 'vitest';
import {
  OFFICIAL_SOURCES,
  OfficialSourceEntry,
  doesRegisterMatchCategory,
  getOfficialRegisterForCategory,
  getVerifiedOfficialSources,
  hasValidVerifiedDate,
} from '../officialSources';

describe('Official Sources Registry & Verified-Date Rule', () => {
  it('excludes UNVERIFIED, null, blank, and invalid lastVerifiedOn entries from rendering', () => {
    const sample: OfficialSourceEntry[] = [
      ...OFFICIAL_SOURCES,
      {
        id: 'alerts',
        label: 'Blank date source',
        url: 'https://nafdac.gov.ng/',
        appliesTo: ['food'],
        kind: 'alerts',
        helperKey: 'official.alerts.helper',
        helperText: 'Helper',
        lastVerifiedOn: '   ',
        verifiedBy: '',
        registerCoverageConfirmedByCategory: {},
      },
      {
        id: 'mas',
        label: 'Null date source',
        url: 'https://nafdac.gov.ng/',
        appliesTo: ['medicine'],
        kind: 'scratch',
        helperKey: 'official.mas.helper',
        helperText: 'Helper',
        lastVerifiedOn: null,
        verifiedBy: '',
        registerCoverageConfirmedByCategory: {},
      },
    ];

    expect(hasValidVerifiedDate({ lastVerifiedOn: 'UNVERIFIED' })).toBe(false);
    expect(hasValidVerifiedDate({ lastVerifiedOn: null })).toBe(false);
    expect(hasValidVerifiedDate({ lastVerifiedOn: 'not-a-date' })).toBe(false);
    expect(hasValidVerifiedDate({ lastVerifiedOn: '2026-12-15' })).toBe(true);

    const verified = getVerifiedOfficialSources(sample);
    expect(verified.map((s) => s.id)).toEqual([
      'napams',
      'greenbook',
      'report-phone',
      'report-email',
    ]);
    expect(verified.find((s) => s.id === 'alerts')).toBeUndefined();
    expect(verified.find((s) => s.id === 'mas')).toBeUndefined();
    expect(verified.find((s) => s.id === 'prascor-sms')).toBeUndefined();
  });

  it('returns null register when category register entry is UNVERIFIED', () => {
    const unverifiedNapams = OFFICIAL_SOURCES.map((s) =>
      s.id === 'napams' ? { ...s, lastVerifiedOn: 'UNVERIFIED' } : s
    );
    expect(getOfficialRegisterForCategory('food', unverifiedNapams)).toBeNull();
  });

  it('maps food/beverage/water to confirmed NAPAMS coverage, cosmetic/household to unconfirmed, and medicine to Greenbook', () => {
    const food = getOfficialRegisterForCategory('food');
    expect(food?.expectedRegister).toBe('napams');
    expect(food?.registerCoverageConfirmed).toBe(true);

    const water = getOfficialRegisterForCategory('water');
    expect(water?.registerCoverageConfirmed).toBe(true);

    const cosmetic = getOfficialRegisterForCategory('cosmetic');
    expect(cosmetic?.expectedRegister).toBe('napams');
    expect(cosmetic?.registerCoverageConfirmed).toBe(false);

    const medicine = getOfficialRegisterForCategory('medicine');
    expect(medicine?.expectedRegister).toBe('greenbook');
    expect(medicine?.registerCoverageConfirmed).toBe(true);

    expect(doesRegisterMatchCategory('napams', 'food')).toBe(true);
    expect(doesRegisterMatchCategory('greenbook', 'food')).toBe(false);
    expect(doesRegisterMatchCategory('greenbook', 'medicine')).toBe(true);
    expect(doesRegisterMatchCategory('napams', 'medicine')).toBe(false);
  });
});
