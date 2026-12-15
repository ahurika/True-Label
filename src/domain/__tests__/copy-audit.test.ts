import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import enMessages from '@/messages/en.json';
import pcmMessages from '@/messages/pcm.json';
import { OFFICIAL_SOURCES } from '@/data/officialSources';
import { evaluateVerdict } from '@/domain/verdict-engine';

const BANNED_WORD_REGEX = /\b(genuine|fake|safe|authentic|original|real|legit|counterfeit)\b/i;
const BANNED_PHRASE_REGEX = /\b(is\s+ok|good\s+to\s+use)\b/i;
const ALL_CAPS_EMPHASIS_REGEX = /\b(NOT|NEVER|WARNING|IMPORTANT|FAKE|REAL|SAFE|FOOD|MEDICINE|OTHER)\b/;

function collectJsonStrings(obj: unknown, out: string[] = []): string[] {
  if (typeof obj === 'string') {
    out.push(obj);
  } else if (obj && typeof obj === 'object') {
    for (const val of Object.values(obj)) {
      collectJsonStrings(val, out);
    }
  }
  return out;
}

describe('Copy & Wording Governance Audit (Step 5f)', () => {
  it('en.json contains zero banned words, zero banned phrases, and zero all-caps emphasis', () => {
    const strings = collectJsonStrings(enMessages);
    for (const text of strings) {
      expect(text, `Banned word in en.json: "${text}"`).not.toMatch(BANNED_WORD_REGEX);
      expect(text, `Banned phrase in en.json: "${text}"`).not.toMatch(BANNED_PHRASE_REGEX);
      expect(text, `All-caps emphasis in en.json: "${text}"`).not.toMatch(ALL_CAPS_EMPHASIS_REGEX);
    }
  });

  it('pcm.json marks all new handoff/result/expiry keys with [needs-native-review] and contains zero banned words', () => {
    const sectionsToCheck = [pcmMessages.result, pcmMessages.officialCheck, pcmMessages.expiry];
    for (const section of sectionsToCheck) {
      for (const [key, val] of Object.entries(section)) {
        expect(val, `pcm.json key "${key}" missing needs-native-review`).toContain('[needs-native-review]');
        expect(val, `Banned word in pcm.json key "${key}"`).not.toMatch(BANNED_WORD_REGEX);
      }
    }
  });

  it('officialSources.ts descriptions and labels contain zero banned words', () => {
    for (const src of OFFICIAL_SOURCES) {
      for (const text of [src.name, src.shortLabel, src.description]) {
        expect(text).not.toMatch(BANNED_WORD_REGEX);
        expect(text).not.toMatch(BANNED_PHRASE_REGEX);
      }
    }
  });

  it('OfficialCheckCard.tsx, result/page.tsx, and shares/[token]/page.tsx authored UI text have zero banned words', () => {
    const files = [
      'src/components/verdict/OfficialCheckCard.tsx',
      'src/app/result/page.tsx',
      'src/app/shares/[token]/page.tsx',
    ];

    for (const rel of files) {
      const fullPath = path.resolve(process.cwd(), rel);
      const source = fs.readFileSync(fullPath, 'utf8');
      // Strip single-line and block comments before checking authored source
      const withoutComments = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      expect(withoutComments, `Banned word found in ${rel}`).not.toMatch(BANNED_WORD_REGEX);
      expect(withoutComments, `Banned phrase found in ${rel}`).not.toMatch(BANNED_PHRASE_REGEX);
    }
  });

  it('Consumer-facing verdict explanations contain zero banned words and zero partial-dataset jargon', () => {
    const baseInput = {
      registrationNumber: 'A1-7128',
      isNumberConfirmedByUser: true,
      brand: 'SampleBrand',
      productName: 'Sample Biscuit',
      manufacturer: 'Pladis',
      isIdentityConfirmedByUser: true,
      category: 'food' as const,
    };

    const scenarios = [
      evaluateVerdict(baseInput, null, null, { preferConsumerVerdicts: true, allowAutomatedScan: true }),
      evaluateVerdict(
        {
          ...baseInput,
          officialCheck: {
            outcome: 'found',
            registerSearched: 'napams',
            productName: 'SampleBrand Sample Biscuit',
            maker: 'Pladis',
            status: 'active',
            enteredAt: '2026-12-15T12:00:00Z',
          },
        },
        null,
        null,
        { preferConsumerVerdicts: true, allowAutomatedScan: true }
      ),
      evaluateVerdict(
        {
          ...baseInput,
          officialCheck: {
            outcome: 'found',
            registerSearched: 'napams',
            productName: 'Other Item',
            maker: 'Other Maker',
            status: 'active',
            enteredAt: '2026-12-15T12:00:00Z',
          },
        },
        null,
        null,
        { preferConsumerVerdicts: true, allowAutomatedScan: true }
      ),
      evaluateVerdict(
        {
          ...baseInput,
          officialCheck: {
            outcome: 'not_found',
            registerSearched: 'napams',
            exactNumberConfirmed: true,
            enteredAt: '2026-12-15T12:00:00Z',
          },
        },
        null,
        null,
        { preferConsumerVerdicts: true, allowAutomatedScan: true }
      ),
    ];

    for (const res of scenarios) {
      expect(res.explanation).not.toMatch(BANNED_WORD_REGEX);
      expect(res.explanation).not.toMatch(BANNED_PHRASE_REGEX);
      expect(res.explanation).not.toMatch(ALL_CAPS_EMPHASIS_REGEX);
      expect(res.explanation.toLowerCase()).not.toContain('curated statutory reference dataset');
      expect(res.explanation.toLowerCase()).not.toContain('partial coverage');
    }
  });
});
