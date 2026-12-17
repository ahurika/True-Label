import { ProductCategory } from '@/domain/types';

export type OfficialSourceId =
  | 'napams'
  | 'greenbook'
  | 'alerts'
  | 'mas'
  | 'report-phone'
  | 'report-email'
  | 'prascor-sms';

export type OfficialSourceKind = 'register' | 'alerts' | 'scratch' | 'report';

export interface OfficialSourceEntry {
  id: OfficialSourceId;
  label: string;
  url?: string;
  appliesTo: ProductCategory[];
  kind: OfficialSourceKind;
  helperKey: string;
  helperText: string;
  /**
   * ISO date (YYYY-MM-DD) when a human reviewer last opened and verified this official link,
   * or "UNVERIFIED" / null when awaiting manual verification.
   * Entries without a valid ISO date NEVER render in the UI.
   */
  lastVerifiedOn: string | null;
  verifiedBy: string;
  registerCoverageConfirmedByCategory: Partial<Record<ProductCategory, boolean>>;
}

const ALL_CATEGORIES: ProductCategory[] = [
  'food',
  'beverage',
  'water',
  'cosmetic',
  'toothpaste',
  'device',
  'herbal',
  'household',
  'medicine',
  'other',
];

const NON_DRUG_CATEGORIES: ProductCategory[] = [
  'food',
  'beverage',
  'water',
  'cosmetic',
  'toothpaste',
  'device',
  'herbal',
  'household',
  'other',
];

/**
 * Approved Nigerian official source registry (docs/NAFDAC_HANDOFF_FIX.md Section 5).
 * Third-party verification sites are strictly forbidden.
 * Any entry with lastVerifiedOn: "UNVERIFIED" (or invalid date) must never render.
 */
export const OFFICIAL_SOURCES: readonly OfficialSourceEntry[] = [
  {
    id: 'napams',
    label: 'NAFDAC register (NAPAMS)',
    url: 'https://registration.nafdac.gov.ng/Home#verify',
    appliesTo: NON_DRUG_CATEGORIES,
    kind: 'register',
    helperKey: 'official.napams.helper',
    helperText: 'Paste the number into the box that says Enter the NAFDAC Number.',
    lastVerifiedOn: '2026-12-15',
    verifiedBy: 'owner',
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
    label: 'NAFDAC Greenbook',
    url: 'https://greenbook.nafdac.gov.ng/',
    appliesTo: ['medicine'],
    kind: 'register',
    helperKey: 'official.greenbook.helper',
    helperText: 'Search by registration number or product name.',
    lastVerifiedOn: '2026-12-15',
    verifiedBy: 'owner',
    registerCoverageConfirmedByCategory: {
      medicine: true,
    },
  },
  {
    id: 'alerts',
    label: 'NAFDAC recalls and alerts',
    url: 'https://nafdac.gov.ng/category/recalls-and-alerts/',
    appliesTo: ALL_CATEGORIES,
    kind: 'alerts',
    helperKey: 'official.alerts.helper',
    helperText: 'Browse official NAFDAC public recall and safety alert notices.',
    lastVerifiedOn: 'UNVERIFIED',
    verifiedBy: '',
    registerCoverageConfirmedByCategory: {},
  },
  {
    id: 'mas',
    label: 'NAFDAC Mobile Authentication Service (MAS)',
    url: 'https://nafdac.gov.ng/our-services/pharmacovigilance-post-market-surveillance/mobile-authentication-service-mas/',
    appliesTo: ['medicine'],
    kind: 'scratch',
    helperKey: 'official.mas.helper',
    helperText: 'Check scratch-code guidance on participating medicine packs.',
    lastVerifiedOn: 'UNVERIFIED',
    verifiedBy: '',
    registerCoverageConfirmedByCategory: {},
  },
  {
    id: 'report-phone',
    label: 'NAFDAC complaints line 0800-1-623322',
    url: 'tel:08001623322',
    appliesTo: ALL_CATEGORIES,
    kind: 'report',
    helperKey: 'official.report.phone',
    helperText: 'Call NAFDAC toll-free to report a suspicious pack.',
    lastVerifiedOn: '2026-12-15',
    verifiedBy: 'owner',
    registerCoverageConfirmedByCategory: {},
  },
  {
    id: 'report-email',
    label: 'sf.alert@nafdac.gov.ng',
    url: 'mailto:sf.alert@nafdac.gov.ng',
    appliesTo: ALL_CATEGORIES,
    kind: 'report',
    helperKey: 'official.report.email',
    helperText: 'Email NAFDAC pharmacovigilance and enforcement.',
    lastVerifiedOn: '2026-12-15',
    verifiedBy: 'owner',
    registerCoverageConfirmedByCategory: {},
  },
  {
    id: 'prascor-sms',
    label: 'NAFDAC PRASCOR SMS 20543',
    appliesTo: ['medicine'],
    kind: 'report',
    helperKey: 'official.report.prascor',
    helperText: 'Report adverse medicine reactions via PRASCOR SMS.',
    lastVerifiedOn: 'UNVERIFIED',
    verifiedBy: '',
    registerCoverageConfirmedByCategory: {},
  },
] as const;

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function hasValidVerifiedDate(
  entry: Pick<OfficialSourceEntry, 'lastVerifiedOn'>
): boolean {
  if (!entry.lastVerifiedOn) return false;
  const trimmed = entry.lastVerifiedOn.trim();
  if (!trimmed || trimmed.toUpperCase() === 'UNVERIFIED') return false;
  if (!ISO_DATE_ONLY_REGEX.test(trimmed)) return false;
  const parsed = Date.parse(`${trimmed}T00:00:00Z`);
  return !isNaN(parsed);
}

/**
 * Returns only official sources with a valid ISO lastVerifiedOn date.
 * Unverified entries ("UNVERIFIED", null, blank, invalid) never render in the UI.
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
  const match = verified.find((s) => s.id === expectedRegister && s.kind === 'register');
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
