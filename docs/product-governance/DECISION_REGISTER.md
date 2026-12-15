# TrueLabel Product Governance — Decision Register

This register records binding architectural, regulatory, UX, and data-integrity decisions governing the TrueLabel application.

---

## DR-001: Disable All Automated Outbound NAFDAC Network Calls

- **Date**: 2026-12-15
- **Status**: Approved & Enforced (`NAFDAC_LIVE_LOOKUP = false`)
- **Context**: TrueLabel does not hold written authorization from NAFDAC for automated server-side querying or HTML scraping of NAPAMS, Greenbook, iRIMS, or public recall pages.
- **Decision**:
  1. Keep provider adapter classes (`nafdac-greenbook-provider.ts`, `nafdac-irims-provider.ts`, `safety-alert-provider.ts`) in the repository for future authorized API onboarding, but gate all outbound network methods behind the compile-time constant `NAFDAC_LIVE_LOOKUP = false` in `src/domain/providers/types.ts`.
  2. `NAFDAC_LIVE_LOOKUP` must never read from `process.env`, ensuring no deployment configuration can accidentally enable automated NAFDAC traffic.
  3. Curated statutory records and safety alerts remain hand-curated with field-level provenance.
  4. Unit (`src/domain/providers/__tests__/no-nafdac-network.test.ts`) and Playwright E2E (`tests/e2e/no-nafdac-network.spec.ts`, `tests/e2e/official-check-flow.spec.ts`) suites fail if any HTTP request targets `nafdac.gov.ng` or `*.nafdac.gov.ng`.

---

## DR-002: Browser Handoff & `user_entered_official` Evidence Tier

- **Date**: 2026-12-15
- **Status**: Approved & Implemented
- **Context**: When TrueLabel's partial statutory dataset has no matching record, leaving consumers at `"Could not confirm"` with database-coverage jargon creates a dead end.
- **Decision**:
  1. Guide the consumer to copy the registration number and open the verified official NAFDAC register (`NAPAMS` for non-drug categories, `Greenbook` for medicines) in their own browser tab (`rel="noopener noreferrer"`), without claiming prefill.
  2. Let the consumer report what NAFDAC showed (`OfficialCheckInput`) and evaluate it deterministically under evidence tier `"user_entered_official"`.
  3. **Distinction from internal partial list (`AGENTS.md` §5.2 preserved)**:
     - Absence in TrueLabel's **own partial reference list** continues to return `Could not confirm`.
     - User-reported `not_found` on NAFDAC's own register returns `Number problem` (*"You reported that NAFDAC's register showed no record for this number."*) **only** when:
       - `registerSearched` matches the product category (`napams` for non-drug, `greenbook` for medicine),
       - `registerCoverageConfirmedByCategory[category]` is `true` in `src/data/officialSources.ts` (`food`, `beverage`, `water`, `medicine` = `true`; `cosmetic`, `toothpaste`, `device`, `herbal`, `household`, `other` = `false` until confirmed by manual owner lookup), and
       - the user explicitly confirms `"I typed exactly <NRN> and NAFDAC showed no record."`
  4. Every result, share receipt, and server-recomputed share page (`/shares/[token]`) derived from user-entered official check data displays `"Based on the NAFDAC result you entered on [date]"`.
  5. Active safety alerts (`Priority 1`) always take precedence over user-entered register checks.
  6. User-entered free text is never stored in telemetry events (`official_check_opened`, `official_result_entered`) or `VerificationAudit` logs—only in the active session result and 30-day share record.

---

## DR-003: Explicit Pack Expiry Date Parsing & 6-Digit Disambiguation

- **Date**: 2026-12-15
- **Status**: Approved & Implemented (`src/domain/date-validation.ts`)
- **Context**: Bare 6-digit expiry codes such as `131026` previously fell through to `Date.parse("131026")`, which V8 interpreted as year `+131026`, suppressing expired-pack warnings on `15 Dec 2026`.
- **Decision**:
  1. Remove `Date.parse` fallback completely from `parsePackDate`.
  2. Accept only explicit formats (`DD/MM/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`, `MM/YYYY`, `MM/YY`, `YYYY-MM-DD`, month names `13 Oct 2026` / `OCT 2026`, bare 4-digit `MMYY`, bare 6-digit, bare 8-digit).
  3. Reject any year outside `2000..2100`. Month-only dates expire at calendar month end (UTC).
  4. Treat bare 6-digit strings where both `DDMMYY` and `YYMMDD` produce valid calendar dates (e.g. `131026` -> `13 Oct 2026` vs `26 Oct 2013`) as **ambiguous**: prompt the user in plain language above the verdict, pre-selecting the reading within `[today - 5 years, today + 10 years]`, evaluate against authoritative server UTC date, and show the expired notice **above the verdict** when past.

---

## DR-004: Single Font Family Audit (`DM Sans` vs `Inter`)

- **Date**: 2026-12-15
- **Status**: Reported & Documented (`DM Sans` retained pending owner review)
- **Context**: Draft `UI_STANDARDS.md` referenced `Inter`, whereas `design-system/README.md` and shipped CSS referenced `DM Sans`.
- **Audit Finding**:
  1. **Shipped font today**: The application ships **DM Sans** exclusively (`@fontsource/dm-sans` `^5.3.0` in `package.json`, imported at weights 400/500/600/700 in `design-system/global.css`, `--font-sans: 'DM Sans', ...` in `design-system/tokens.css`).
  2. **Glyph distinguishability at 32 px (`--text-code: 32px` on `.tl-number-plate-value`)**:
     - As documented in `design-system/typography.css` lines 67–69, the bundled `@fontsource/dm-sans` font tables do **not** include OpenType `'tnum'` (tabular numerals) or `'zero'` (slashed zero) substitutions.
     - `0` vs `O`: `0` renders as a noticeably narrower oval than the wider geometric circular `O`, so `0` and `O` remain distinguishable by width at 32 px, though `0` has **no slash or dot**.
     - `1` vs `l` vs `I`: `1` has an angled top-left flag/nose and is distinguishable from `I`/`l`; however, uppercase `I` and lowercase `l` are both plain vertical stems in DM Sans (mitigated partially on registration plates because registration numbers are uppercased, eliminating lowercase `l`).
  3. **Alignment action taken**: Kept the shipped `DM Sans` font unchanged and aligned `.agents/rules/design-system.md` with `design-system/README.md` and `design-system/tokens.css` so all repository files agree on `DM Sans`. If true OpenType slashed-zero (`zero`) and tabular figures (`tnum`) are desired on the 32 px registration plate, the owner may approve migrating `@fontsource/dm-sans` to `@fontsource/inter` in a dedicated visual update.

---

## Owner Runbook: How to Refresh Official Sources (`src/data/officialSources.ts`)

Every official link shown in TrueLabel must be verified by a human in a regular web browser **at least once every 90 days**. Never run scripts, crawlers, or automated health checks against NAFDAC websites.

1. Open `src/data/officialSources.ts`.
2. For each entry (`napams`, `greenbook`, `alerts`, `mas`, `report-phone`, `report-email`, `prascor-sms`):
   - Open the `url` manually in your phone or desktop browser.
   - Confirm the page loads over HTTPS on the official `nafdac.gov.ng` domain, the search box or contact detail still matches `helperText`, and no broken redirect occurs.
3. Update `lastVerifiedOn` to today's ISO date (`"YYYY-MM-DD"`) and set `verifiedBy` (e.g. `"owner"`).
   - Leave any unconfirmed entry set to `"UNVERIFIED"` — TrueLabel automatically hides `"UNVERIFIED"` entries from users.
4. If you manually confirm that NAPAMS returns complete registration records for an additional category (e.g. `cosmetic` or `toothpaste`), set `registerCoverageConfirmedByCategory.<category>` to `true` and log the sample NAFDAC lookup date in this register.
5. Run `npm test` (which executes `src/data/__tests__/officialSources.test.ts` and `src/domain/__tests__/copy-audit.test.ts`) before committing.
