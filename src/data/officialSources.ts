import { ProductCategory } from '@/domain/types';

export type OfficialSourceId = 'napams' | 'greenbook' | 'nafdac_alerts' | 'nafdac_mas';

export interface OfficialSourceEntry {
  id: OfficialSourceId;
  name: string;
  shortLabel: string;
  url: string;
  description: string;
  categories: ProductCategory[];
  /**
   * ISO date (YYYY-MM-DD) when a human reviewer last opened and verified this official link.
   * Entries without a valid verifiedAt date NEVER render in the UI or handoff flow.
   */
  verifiedAt: string | null;
  verifiedBy?: string;
  registerCoverageConfirmedByCategory: Partial<Record<ProductCategory, boolean>>;
}

/**
 * Approved Nigerian official source registry.
 * Third-party verification sites are strictly forbidden.
 * Every source must carry a valid verifiedAt date before rendering.
 */
export const OFFICIAL_SOURCES: readonly OfficialSourceEntry[] = [
  {
    id: 'napams',
    name: 'NAFDAC Product Registration Portal (NAPAMS)',
    shortLabel: 'NAFDAC register (NAPAMS)',
    url: 'https://registration.nafdac.gov.ng/Home#verify',
    description: 'Official NAFDAC verification page for food, beverage, water, and general regulated packs.',
    categories: ['food', 'beverage', 'water', 'cosmetic', 'toothpaste', 'device', 'herbal', 'household', 'other'],
    verifiedAt: '2026-12-15',
    verifiedBy: 'product-owner-manual-check',
    registerCoverageConfirmedByCategory: {
      food: true,
      beverage: true,
      water: true,
      cosmetic: false,
      toothpaste: false,
      device: false,
      herbal: false,
      household: false,
      other: false,
    },
  },
  {
    id: 'greenbook',
    name: 'NAFDAC Green Book (Registered Medicines)',
    shortLabel: 'NAFDAC Greenbook',
    url: 'https://greenbook.nafdac.gov.ng/',
    description: 'Official NAFDAC searchable register of approved human medicines.',
    categories: ['medicine'],
    verifiedAt: '2026-12-15',
    verifiedBy: 'product-owner-manual-check',
    registerCoverageConfirmedByCategory: {
      medicine: true,
    },
  },
  {
    id: 'nafdac_alerts',
    name: 'NAFDAC Public Recalls and Safety Alerts',
    shortLabel: 'NAFDAC safety alerts',
    url: 'https://nafdac.gov.ng/category/recalls-and-alerts/',
    description: 'Official NAFDAC recall and safety warning notices.',
    categories: ['medicine', 'food', 'beverage', 'water', 'cosmetic', 'toothpaste', 'device', 'herbal', 'household', 'other'],
    verifiedAt: '2026-12-15',
    verifiedBy: 'product-owner-manual-check',
    registerCoverageConfirmedByCategory: {},
  },
  {
    id: 'nafdac_mas',
    name: 'NAFDAC Mobile Authentication Service (MAS)',
    shortLabel: 'NAFDAC scratch-code scheme',
    url: 'https://nafdac.gov.ng/our-services/pharmacovigilance-post-market-surveillance/mobile-authentication-service-mas/',
    description: 'Official NAFDAC guide to SMS scratch-code verification on participating medicines.',
    categories: ['medicine'],
    verifiedAt: '2026-12-15',
    verifiedBy: 'product-owner-manual-check',
    registerCoverageConfirmedByCategory: {},
  },
] as const;

export function hasValidVerifiedDate(entry: Pick<OfficialSourceEntry, 'verifiedAt'>): boolean {
  if (!entry.verifiedAt || !entry.verifiedAt.trim()) return false;
  const parsed = Date.parse(entry.verifiedAt);
  return !isNaN(parsed);
}

/**
 * Returns only official sources with a valid verifiedAt date.
 * Unverified entries must never render in the UI.
 */
export function getVerifiedOfficialSources(
  sources: readonly OfficialSourceEntry[] = OFFICIAL_SOURCES
): OfficialSourceEntry[] {
  return sources.filter(hasValidVerifiedDate);
}

/**
 * Returns the verified official register matching a product category
 * and whether register coverage is confirmed for that category.
 */
export function getOfficialRegisterForCategory(
  category: ProductCategory,
  sources: readonly OfficialSourceEntry[] = OFFICIAL_SOURCES
): {
  source: OfficialSourceEntry;
  expectedRegister: 'greenbook' | 'napams';
  registerCoverageConfirmed: boolean;
} | null {
  const verified = getVerifiedOfficialSources(sources);
  const expectedRegister: 'greenbook' | 'napams' = category === 'medicine' ? 'greenbook' : 'napams';
  const match = verified.find((s) => s.id === expectedRegister);
  if (!match) return null;

  return {
    source: match,
    expectedRegister,
    registerCoverageConfirmed: Boolean(match.registerCoverageConfirmedByCategory[category]),
  };
}

/**
 * Checks whether the user searched the right NAFDAC register for the product category.
 */
export function doesRegisterMatchCategory(
  registerSearched: 'napams' | 'greenbook',
  category: ProductCategory
): boolean {
  if (category === 'medicine') {
    return registerSearched === 'greenbook';
  }
  return registerSearched === 'napams';
}
