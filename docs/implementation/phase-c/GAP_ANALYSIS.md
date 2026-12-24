# Workstream B — Prioritized Gap Analysis (`P0` Through `P4`)

> **Baseline Compared:** Actual repository implementation (`CURRENT_IMPLEMENTATION_AUDIT.md`) vs. Accepted Phase B.2.1 Specification (`docs/product-strategy/`)  
> **De-Duplication Rule:** Every distinct defect or missing capability is assigned **one** canonical Gap ID and cross-referenced by downstream plans.

---

## Priority Legend

- **`P0` — Critical Correctness, Safety & Trust:** Can produce false verification claims, suppress active safety recalls, expose synthetic fixtures as official records, or leak/burn protected resources. **Must be fixed before any pilot testing.**
- **`P1` — Pilot Blockers:** Missing core capabilities required to run the narrowed `medicine`, `food`, and bottled/canned `beverage` pilot honestly (`PO-DEC-01`..`09`).
- **`P2` — Reliability, Persistence & Operational Readiness:** Serverless state durability, schema compatibility, rate-limiting/spend guardrails, retention crons, and Lookup normalization.
- **`P3` — Consumer Experience, Cleanup & Usability:** Journey streamlining, inline category switcher, orphaned-route cleanup, bilingual wiring, and WCAG polish.
- **`P4` — Future Category & Platform Expansion:** Non-pilot waves (`water`, `herbal`, `device`, `cosmetic`/`toothpaste`, `household` split, `electronics`, `other`) and TrueLabel Business.

---

## 1. `P0` — Critical Correctness, Safety & Trust Gaps

### `GAP-P0-01`: Item Authentication (`Rule 0`) Short-Circuits Active Safety Recalls and Identity/License Mismatches, While Ignoring Replayed/Invalid PINs
- **Priority:** `P0`
- **Existing Behavior:** `evaluateVerdictInternal` checks `options?.authenticationResult?.status === 'authenticated'` at **Rule 0** and returns `'authentication_confirmed'` immediately—skipping `alertMatch` (Rule 1) and registration/identity checks (Rule 2). Conversely, if `authenticationResult.status` is `'already_verified'` (cloned/replayed PIN) or `'invalid_code'`, `verdict-engine.ts` never checks those failure statuses and allows matching copied packaging text to return `'registration_verified'`.
- **Expected Behavior:** (1) `Verified` (`item_verified`) requires valid `D4` item authentication **plus** matched `D2` identity **plus** valid applicable `D1` regulatory status **plus** unexpired `D3` label (`PO-DEC-01`); (2) an active `D5` `Safety alert` always suppresses positive `Verified` / `Records match` hero messaging while preserving `D1–D4` findings in details (`PO-DEC-02`); (3) `'already_verified'` or `'invalid_code'` from an authorized `Family D` provider immediately triggers `Discrepancy detected`.
- **Evidence from Repository:** `src/domain/verdict-engine.ts:169–192, 250–278`.
- **Affected Files / Modules:** `src/domain/verdict-engine.ts`, `src/domain/decision/*` (new/evolved), `src/domain/__tests__/consumer-verdicts.test.ts`.
- **Dependencies:** None (pure TypeScript domain fix).
- **Proposed Remediation:** Refactor decision evaluation into orthogonal `D1–D4` primary evaluation and `D5` safety evaluation; check `negative_match` conflicts (`already_verified`, `invalid_code`, identity/strength/license mismatch) before `Verified` and `Records match`, and apply `D5 == active_safety_alert` hero suppression at the top presentation contract.
- **Acceptance Criteria:** Unit tests prove: (a) `authenticated` PIN + active batch recall → `Safety alert` hero (`Verified` suppressed, auth match preserved in evidence breakdown); (b) `authenticated` PIN + mismatched product name or expired license → `Discrepancy detected`; (c) `already_verified` or `invalid_code` PIN + matching NRN → `Discrepancy detected`.
- **Risk if Unresolved:** Consumers scanning a recalled contaminated batch or a pack with a cloned/replayed PIN could be shown a positive green hero confirmation.

---

### `GAP-P0-02`: Safety Alert Database Failures Silently Report `"No Alert"` Instead of `Safety Check Unavailable`
- **Priority:** `P0`
- **Existing Behavior:** In `findAlertMatch()`, any database exception inside `prisma.alert.findMany()` is caught and logged (`repository.ts:819–821`), falling through to `CURATED_PUBLIC_ALERTS` (which filters to `[]` in `NODE_ENV=production` because all fixtures have `isSyntheticFixture: true`) and returning `null`—causing `NafdacSafetyAlertProvider` to return `status: 'no_alert'`. Furthermore, `VerificationOrchestrator.verify()` (`lines 295–315, 371–378`) ignores `alertResult.status === 'error' | 'unavailable'` and passes `matchedAlertEvidence = null` to `evaluateVerdict`, while `safety-alert-provider.ts:196` hardcodes `indexFreshnessDate = '2026-11-23T00:00:00Z'`.
- **Expected Behavior:** Safety evaluation (`D5`) must distinguish three explicit availability states (`PHASE_B21_FINAL_REVIEW.md` §4): (1) `active_safety_alert`, (2) `no_matching_alert_in_checked_index` (with dynamic DB `MAX(lastCheckedAt)` freshness and `14-day` staleness check), and (3) `safety_source_unavailable` / `safety_check_inconclusive` (rendering an explicit **`Safety check unavailable`** warning strip without inventing a recall, showing `DO NOT USE`, claiming no recall exists, or falsifying independent `D1–D4` findings).
- **Evidence from Repository:** `src/lib/db/repository.ts:713–826`, `src/domain/providers/safety-alert-provider.ts:190–287`, `src/domain/providers/verification-orchestrator.ts:295–315`, `src/domain/evidence-validation.ts:25` (`7` days instead of `14`).
- **Affected Files / Modules:** `src/lib/db/repository.ts` (new `findAlertMatchDetailed`), `src/domain/providers/safety-alert-provider.ts`, `src/domain/evidence-validation.ts`, `src/domain/providers/verification-orchestrator.ts`, `src/app/result/page.tsx`.
- **Dependencies:** None for outage state propagation; `PO-DEC-06` for batch-omitted recall UX (`GAP-P1-03`).
- **Proposed Remediation:** Add `findAlertMatchDetailed()` returning `{ match, advisories, indexFreshnessDate, totalEligibleAlerts, lookupFailedOrTimedOut }` (never falling back to synthetic fixtures or swallowing DB errors in production); update `evidence-validation.ts` alert window to `14 days`; propagate 3-state `safetyState` through orchestrator and `/result`.
- **Acceptance Criteria:** Simulated Neon timeout/disconnect in `NODE_ENV=production` returns `safetyState: 'safety_source_unavailable'`, renders *"Safety recall check unavailable"* on `/result`, and emits zero `"no alerts found"` copy.
- **Risk if Unresolved:** During a database outage, TrueLabel falsely implies a recalled medicine or food product has no active recall notices.

---

### `GAP-P0-03`: Unit-Aware Medicine Strength & Ingredient Checks Are Bypassed on Statutory Database Records
- **Priority:** `P0`
- **Existing Behavior:** `DbRegistryRecordRow` (`repository.ts:17–39`) and `StatutoryRegistryProvider` (`statutory-registry-provider.ts:76–95`) omit `dosageForm`, `activeIngredients`, and `strength` when mapping Prisma `RegistryRecord` rows, and `evaluateVerdictInternal()` (`verdict-engine.ts:448–1008`) never calls `compareMedicineStrengths()` against `registryRecord` (calling it only on user-entered `OfficialCheckInput` at `line 1262`). In addition, `VerificationOrchestrator.verify()` (`lines 411–429`) checks `consistencyChecks` only for `cross_source_conflict`, ignoring critical `strength`, `active_ingredients`, and `dosage_form` mismatches computed in `consistency.ts`.
- **Expected Behavior:** For `medicine`, when dosage form carries strength, `D2`/`D3` comparison against local Neon `RegistryRecord`s MUST enforce unit-aware strength matching (`500mcg != 500mg`, `20mg != 20mg/120mg`), triggering `Discrepancy detected` on unit/value conflict and `Unable to verify` (`inconclusive_result`) on unparseable strength.
- **Evidence from Repository:** `src/lib/db/repository.ts:17–39, 80–107`, `src/domain/providers/statutory-registry-provider.ts:76–95`, `src/domain/verdict-engine.ts:24, 513–617, 968–1008`, `src/domain/providers/verification-orchestrator.ts:411–429`.
- **Affected Files / Modules:** `src/lib/db/repository.ts`, `src/domain/types.ts` (`RegistryRecordEvidence`), `src/domain/providers/statutory-registry-provider.ts`, `src/domain/verdict-engine.ts`.
- **Dependencies:** Seeded medicine records storing structured `strength` (in `fieldProvenance.strength` or additive column) and `activeIngredients`.
- **Proposed Remediation:** Map `dosageForm`, `activeIngredients`, and `strength` through `mapDbRegistryRecordToEvidence` → `StatutoryRegistryProvider` → `RegistryRecordEvidence`, and invoke `compareMedicineStrengths()` directly inside the primary medicine identity gate in `verdict-engine.ts`.
- **Acceptance Criteria:** Production-mode test with seeded `04-0411` (`Paracetamol 500mg`) scanned against a pack claiming `Paracetamol 500mcg` or `Paracetamol 1000mg` returns `Discrepancy detected`; unparseable strength returns `Unable to verify`.
- **Risk if Unresolved:** Counterfeit or wrong-strength medicines reusing a valid NAFDAC registration number pass statutory DB verification as matching records.

---

### `GAP-P0-04`: Public `/reference` Page Displays Synthetic Test Fixtures as Verified Official NAFDAC Records in Production
- **Priority:** `P0`
- **Existing Behavior:** `src/app/reference/page.tsx` (linked in `MAIN_NAVIGATION` at `src/config/navigation.ts:53`) imports `CURATED_REGISTRY_RECORDS` (`repository.ts:161–332`) directly and renders all 8 items—including 6 `synthetic_test_fixture` items (`isSyntheticFixture: true`, `isProductionEligible: false`) and 2 unverified/historical items—under the headline *"Verified packaging reference cards curated from published NAFDAC Official Gazettes"*.
- **Expected Behavior:** Synthetic test fixtures and unverified records must **never** appear in any consumer-facing UI or API response in any environment presented as real data. `/reference` must query only `isProductionEligible: true` Neon records passing `validateRegistryRecordProvenance` (or display an honest empty/pilot-scope state when zero reference cards are published).
- **Evidence from Repository:** `src/app/reference/page.tsx:6, 30–32, 42–75`, `src/lib/db/repository.ts:161–332`, `src/config/navigation.ts:50–58`.
- **Affected Files / Modules:** `src/app/reference/page.tsx`, `src/lib/db/repository.ts` (move test fixtures to `src/domain/__tests__/fixtures/`).
- **Dependencies:** None.
- **Proposed Remediation:** Query provenance-validated DB records (`isProductionEligible: true`) in `/reference` with an honest empty fallback, and relocate `CURATED_REGISTRY_RECORDS` / `CURATED_PUBLIC_ALERTS` synthetic fixtures out of production runtime imports into dedicated test fixture modules.
- **Acceptance Criteria:** Automated test rendering `/reference` with `NODE_ENV=production` and `0` eligible DB rows asserts zero synthetic registration numbers (`01-0812`, `A0-1234`, `04-5678`, `01-0023`, `02-4411`, `04-9999`) appear in HTML output.
- **Risk if Unresolved:** Direct violation of TrueLabel's core non-fabrication rule: real Nigerian shoppers browsing `/reference` see fabricated NAFDAC registration numbers for real Nigerian brands (*Peak*, *Golden Penny*, *Gino*, *Beecham*).

---

### `GAP-P0-05`: Auto-Scan Copies `brandName` Into Missing `productName`, Weakening Brand-Only Match Protection
- **Priority:** `P0`
- **Existing Behavior:** In `src/app/scan/reading/page.tsx:76`, `const productName = ext.productName || ext.brandName || '';` silently copies the brand name into `productName` whenever OCR fails to read a product title. Meanwhile, `pack-parser.ts:96–129` fabricates product names (`"Full Cream Evaporated Milk"`, `"Semovita (Fortified Wheat Flour)"`) from brand keywords in non-JSON regex fallback mode.
- **Expected Behavior:** Observed pack `productName` must reflect only text actually extracted as the product name—never synthesized from a brand keyword or copied from `brandName` (`Phase A.2` brand-only bypass rule).
- **Evidence from Repository:** `src/app/scan/reading/page.tsx:76`, `src/lib/ocr/pack-parser.ts:102–129`.
- **Affected Files / Modules:** `src/app/scan/reading/page.tsx`, `src/lib/ocr/pack-parser.ts`.
- **Dependencies:** None.
- **Proposed Remediation:** Change `reading/page.tsx:76` to `const productName = ext.productName || '';` and remove brand-to-product fabrication rules in `pack-parser.ts:102–129`.
- **Acceptance Criteria:** When OCR extracts `{ brandName: "Emzor", productName: "", registrationNumber: "04-0411" }`, `/api/verify` receives `productName: ""` and returns `Unable to verify` (`RECORD_FOUND_PACK_UNCOMPARED`) rather than matching `"Emzor"` against product tokens.
- **Risk if Unresolved:** A pack showing only a brand logo and a copied NRN could bypass the missing-product-name safeguard.

---

## 2. `P1` — Narrowed Initial Pilot Blockers (`medicine`, `food`, Bottled/Canned `beverage`)

### `GAP-P1-01`: Four-Outcome Primary Model & Distinct Visual Styling Not Yet Implemented (`PO-DEC-01`)
- **Priority:** `P1`
- **Existing Behavior:** Engine outputs 6 `ConsumerVerdictCode` / 4 `LegacyVerdictCodeV4` values (`types.ts:23–40`); `/result` (`lines 29–50`) displays legacy titles (`Registered and matches`, `Number problem`, `Could not confirm`); `VerdictSlip.tsx:49–54` applies the identical `data-verdict="registered"` visual styling and `LedgerIcon` to both `authentication_confirmed` and `registration_verified`.
- **Expected Behavior:** Implement the four mutually exclusive primary outcomes (`Verified` [`item_verified`], `Records match — pack not authenticated` [`documentary_match`], `Discrepancy detected` [`discrepancy_detected`], `Unable to verify` [`unable_to_verify`]) with distinct visual tokens/icons so `Records match` is never confused with `Verified` and permanently carries the copied-identifier warning.
- **Evidence from Repository:** `src/domain/types.ts:23–188`, `src/domain/verdict-engine.ts`, `src/components/verdict/VerdictSlip.tsx:49–62`, `src/app/result/page.tsx:29–50`.
- **Affected Files / Modules:** `src/domain/types.ts`, `src/domain/verdict-engine.ts`, `src/components/verdict/VerdictSlip.tsx`, `src/components/verdict/VerdictIcon.tsx`, `design-system/components.css`, `src/app/result/page.tsx`, `src/app/shares/[token]/page.tsx`.
- **Dependencies:** `GAP-P0-01`, `GAP-P2-02` (`TD-01` DB enum coexistence).
- **Proposed Remediation:** Introduce canonical `PrimaryOutcomeCode` + `SafetyPlaneState` alongside backward-compatible `verdict` adapter mapping; add a distinct documentary-match CSS token (`data-verdict="records-match"`) separate from `data-verdict="verified"`.
- **Acceptance Criteria:** Visual, component, and E2E tests confirm distinct titles, icons, CSS tokens, and mandatory copied-identifier caveat on `Records match — pack not authenticated` (including `OfficialCheckCard` matches).
- **Risk if Unresolved:** Violates `PO-DEC-01`; shoppers conflate unauthenticated documentary matches with physical pack authentication.

---

### `GAP-P1-02`: Deterministic 4-Tier Category Classifier, `\bml\b` Bug Fix, Pilot-Scope Gating & Inline Switcher Missing (`PO-DEC-03`, `PO-DEC-05`)
- **Priority:** `P1`
- **Existing Behavior:** `ExtractionSchema` defaults missing category to `'food'` (`pack-parser.ts:31`); `pack-parser.ts:96` classifies `\bml\b` as `'medicine'`; `/scan/reading` trusts AI's `ext.category` unconditionally; `/review/enter` uses `'other'` as `"Auto-detect"` (mixing `other` with `unclassified` — `UM-05`); scans of pilot-excluded `herbal`, `device`, or `sachet water` are not gated; `/result` has no inline category switcher.
- **Expected Behavior:** Enforce 4-tier deterministic precedence (1. Reliable DB product match → 2. Statutory identifier syntax & validated context [`ml` never implies `medicine`] → 3. User-confirmed category → 4. AI suggestion); prompt user confirmation when ambiguous before waiving regulatory checks; disclose pilot-exclusion clearly on `herbal`/`device`/sachet `water`; expose `Checked as: [Category] · Change` on `/result`.
- **Evidence from Repository:** `src/lib/ocr/pack-parser.ts:31, 96`, `src/app/scan/reading/page.tsx:80`, `src/app/review/enter/page.tsx:26, 244`, `src/app/result/page.tsx:282–285, 594`.
- **Affected Files / Modules:** `src/domain/classification/category-classifier.ts` (new), `src/domain/classification/category-profiles.ts` (new), `src/lib/ocr/pack-parser.ts`, `src/app/api/verify/route.ts`, `src/app/review/enter/page.tsx`, `src/app/result/page.tsx`.
- **Dependencies:** None.
- **Proposed Remediation:** Remove `.default('food')` coercion to `'unclassified'` in intake schema, delete `\bml\b` from medicine regex, implement `resolveDeterministicCategory()`, gate non-pilot categories to honest `Unable to verify` (`OUTSIDE_INITIAL_PILOT`), and add inline category selector on `/result`.
- **Acceptance Criteria:** `330ml` canned beverage never classifies as `medicine`; unnumbered blurry pack prompts category confirmation rather than silently defaulting to `other`; 1-tap category change on `/result` re-evaluates `/api/verify`.
- **Risk if Unresolved:** AI category guesses silently disable or misapply NAFDAC regulatory rules (`CRIT-05`).

---

### `GAP-P1-03`: Broad Substring Recall Matching & Missing Lifecycle / Batch-Specificity Controls (`PO-DEC-02`, `PO-DEC-06`)
- **Priority:** `P1`
- **Existing Behavior:** `findAlertMatch` (`repository.ts:764–768`) matches `affectedPackNames` via `normP.includes(normProd) || normProd.includes(normP)` without requiring brand alignment, lifecycle `alertStatus == 'active'`, or batch-vs-product-wide distinction (`isProductWideRecall`).
- **Expected Behavior:** Enforce all 7 alert-matching criteria (`VERIFICATION_DECISION_MODEL.md` §3.5): authority/provenance, `14-day` freshness disclosure, brand + core product token alignment (no cross-brand generic `"Paracetamol"` matches), batch/serial vs. product-wide specificity (incorporating pending `PO-DEC-06` when pack batch is omitted on a batch-scoped recall), confidence, severity, and `active` status.
- **Evidence from Repository:** `src/lib/db/repository.ts:739–817`, `src/domain/alert-matching.ts` (currently unused by `repository.ts`!).
- **Affected Files / Modules:** `src/domain/alert-matching.ts`, `src/lib/db/repository.ts`, `prisma/schema.prisma` (additive `Alert` fields in Phase D.1).
- **Dependencies:** Product Owner confirmation of `PO-DEC-06` + Phase D.1 additive `Alert` columns.
- **Proposed Remediation:** Consolidate duplicate alert matchers so `repository.ts` delegates matching logic to a single hardened pure function in `src/domain/alert-matching.ts` enforcing brand+product alignment, `alertStatus === 'active'`, and `isProductWideRecall`.
- **Acceptance Criteria:** Generic `"Paracetamol"` pack from Brand B never triggers Brand A's batch recall; withdrawn/superseded alerts never trigger active hero overrides; batch-omitted behavior matches `PO-DEC-06`.
- **Risk if Unresolved:** False `DO NOT USE` recall alarms on unaffected products or batches.

---

### `GAP-P1-04`: Zero Production-Eligible Seed Records Across Pilot Categories (`medicine`, `food`, `beverage`) (`PO-DEC-03`, `PO-DEC-07`)
- **Priority:** `P1`
- **Existing Behavior:** `prisma/seed.ts` seeds `0` records with `isProductionEligible: true` and `0` `beverage` sources or records, yielding a `100%` local DB miss rate in production.
- **Expected Behavior:** Curate `150–250` high-frequency `medicine`, `food`, and bottled/canned `beverage` records plus active NAFDAC public recalls via a documented two-person human review process (`Curator != Independent Verifier`) with all 9 provenance attributes (`PILOT_DATA_GOVERNANCE.md`).
- **Evidence from Repository:** `prisma/seed.ts:15–365`.
- **Affected Files / Modules:** `prisma/seed.ts`, `data/pilot-seed/*` (planned audited dataset & validator script).
- **Dependencies:** `POL-03` (reviewer roster designation) + Phase D.1 additive `changeHistory` / `ongoing_renewal` / `normalizedRegistrationNumber` columns.
- **Proposed Remediation:** Build offline seed-validation CLI enforcing two-reviewer sign-off + `validateRegistryRecordProvenance` / `validateAlertProvenance` in `NODE_ENV=production`, and curate the initial 150–250 pilot dataset.
- **Acceptance Criteria:** `150–250` pilot records and initial recalls pass production provenance validation with `curatorId !== verifierId` and `0` synthetic rows marked `isProductionEligible: true`.
- **Risk if Unresolved:** Every single scan in production misses the local DB and forces manual portal handoff.

---

### `GAP-P1-05`: Invalid GTIN Check Digits and Barcode-Only Lookups Fail Silently Instead of Surfacing Identity / Discrepancy Findings
- **Priority:** `P1`
- **Existing Behavior:** `Gs1TraceabilityProvider` (`lines 190–218`) returns `status: 'not_traceable'` both when no barcode exists *and* when a printed barcode fails Modulo-10 check-digit validation (`!gtinValidation.isValid`), and `verdict-engine.ts` never treats an invalid printed GTIN check digit as `Discrepancy detected`. Additionally, `POST /api/verify` (`verify/route.ts:55–82`) and `/review/enter` (`lines 66–72`) reject barcode-only requests with validation errors.
- **Expected Behavior:** Separate `invalid_gtin_check_digit` (`negative_match` → `Discrepancy detected`) from `no_barcode_present`; allow barcode-only intake in `/review/enter` and `/api/verify`; cross-check GS1 DataMatrix `AI (17)` expiry and `AI (10)` batch against printed label text (`Family C`).
- **Evidence from Repository:** `src/domain/providers/gs1-traceability-provider.ts:190–218, 307`, `src/app/api/verify/route.ts:55–82`, `src/app/review/enter/page.tsx:66–72`.
- **Affected Files / Modules:** `src/domain/providers/gs1-traceability-provider.ts`, `src/domain/providers/types.ts`, `src/domain/verdict-engine.ts`, `src/app/api/verify/route.ts`, `src/app/review/enter/page.tsx`.
- **Dependencies:** None.
- **Proposed Remediation:** Add explicit `'invalid_check_digit'` / `'no_barcode'` statuses on `TraceabilityProviderResult`, remove `12h` cache when `parsedSerial` is present (`line 307`), add `allowedHosts` check (`line 248`), and permit `barcodeData` as a valid search identifier in `VerifyRequestSchema`.
- **Acceptance Criteria:** Entering or scanning a 13-digit barcode with a corrupted check digit returns `Discrepancy detected` citing the invalid GS1 check digit; valid barcode-only input executes cleanly without HTTP 400.
- **Risk if Unresolved:** Obvious fabricated barcodes on counterfeit packs go unflagged.

---

## 3. `P2` — Reliability, Persistence, Security & Data-Layer Gaps

### `GAP-P2-01`: Volatile In-Memory `Map` Stores for Scans and 30-Day Share Links & Missing Retention Cleanup Cron (`PO-DEC-09`, `TD-05`)
- **Priority:** `P2` *(Priority 1 infrastructure blocker before pilot launch)*
- **Existing Behavior:** `scan-store.ts:38` (`transientScanCache`) and `share-store.ts:38` (`transientShareCache`) store state in Node process `Map`s that evaporate on Vercel cold starts; `scan-store.ts:27` allows `rawTextExcerpt`; `shares/[token]/page.tsx:24` reads the static cached snapshot without server recomputation; `src/app/api/` has zero cron cleanup routes for expired `ShareRecord` (`30d`) or `VerificationAudit` (`90d` pending `POL-01`).
- **Expected Behavior:** Persist `EphemeralScan` in Upstash Redis (`EX 1800`, `rawTextExcerpt` stripped per `TD-05`), persist `ShareRecord` in Neon PostgreSQL (`SHA-256` `tokenHash`, `30d` `expiresAt`, deterministic recomputation on read), and run an authenticated daily `/api/cron/cleanup` route (`CRON_SECRET` Bearer check).
- **Evidence from Repository:** `src/lib/server/scan-store.ts:27, 38`, `src/lib/server/share-store.ts:38`, `src/app/shares/[token]/page.tsx:24`, `prisma/schema.prisma:205–219, 272–290`.
- **Affected Files / Modules:** `src/lib/server/scan-store.ts`, `src/lib/server/share-store.ts`, `src/app/api/shares/**`, `src/app/shares/[token]/page.tsx`, `src/app/api/cron/cleanup/route.ts` (new).
- **Dependencies:** `GAP-P2-02` (`ShareRecord` enum/column migration) and `POL-01` (confirming `90-day` audit purge window).
- **Proposed Remediation:** Implement async Upstash Redis `scan-store` (in-memory fallback strictly in `NODE_ENV === 'test'`), Prisma `ShareRecord` repository returning `HTTP 503` if Neon is down (never falling back to volatile RAM in production), and `GET /api/cron/cleanup`.
- **Acceptance Criteria:** Simulated cold-start (clearing module `Map`s) retains active `scanId` in Redis (`TTL <= 1800s`, zero `rawTextExcerpt`) and 30-day `/shares/[token]` in Neon; expired share returns `404` before cron runs and is hard-deleted by cron.
- **Risk if Unresolved:** Shared verification links break minutes after creation on Vercel Serverless.

---

### `GAP-P2-02`: Prisma Schema Enum Gaps (`ongoing_renewal`, `ShareRecord.verdict`), Unnormalized SQL NRN Queries & `lastVerifiedAt` Overwrite (`PO-DEC-04`, `TD-01`, `TD-03`)
- **Priority:** `P2`
- **Existing Behavior:** (1) `enum RegistryStatus` (`schema.prisma:25–29`) lacks `ongoing_renewal`; (2) `ShareRecord.verdict` (`line 209`) is locked to 4 legacy `Verdict` values (`TD-01`); (3) `findRegistryRecordDetailed` (`repository.ts:441–445`) uses raw `equals` (`'A17128'` misses `'A1-7128'`); (4) `verification-orchestrator.ts:334` overwrites `lastVerifiedAt` with `rec.retrievedAt`.
- **Expected Behavior:** Additive expand-and-contract migration via `DIRECT_URL` adding `ongoing_renewal`, 4-outcome `Verdict` values + `ShareRecord.safetyAlertState` / `verdictPayload`, indexed `RegistryRecord.normalizedRegistrationNumber` + `changeHistory`, and `Alert` lifecycle/specificity columns (`DATABASE_MIGRATION_PLAN.md`), while fixing `lastVerifiedAt` preservation in `VerifiedProductRecord`.
- **Evidence from Repository:** `prisma/schema.prisma:25–60, 117–219`, `src/lib/db/repository.ts:441–446`, `src/domain/providers/types.ts:31–54`, `src/domain/providers/verification-orchestrator.ts:334`.
- **Affected Files / Modules:** `prisma/schema.prisma`, `prisma/migrations/*`, `src/lib/db/repository.ts`, `src/domain/providers/types.ts`, `src/domain/providers/verification-orchestrator.ts`.
- **Dependencies:** `TD-01` & `TD-03` approval + Neon Preview dry-run (`Gate D1-Exit`).
- **Proposed Remediation:** Execute additive Migration 1 on Neon Preview, backfill `normalizedRegistrationNumber`, query `normalizedRegistrationNumber = normalizeRegistrationNumber(input)`, and pass `lastVerifiedAt` end-to-end.
- **Acceptance Criteria:** Querying `'a1 7128'`, `'A17128'`, or `'A1-7128'` hits the same indexed Neon row; refreshed records (`retrievedAt` 120d ago, `lastVerifiedAt` 5d ago) pass the 90-day freshness gate.
- **Risk if Unresolved:** OCR spacing/hyphen variations cause false registry misses; refreshed records falsely expire at 90 days; `ShareRecord` writes fail on new outcomes.

---

### `GAP-P2-03`: Unthrottled OCR / Share Endpoints, Unimplemented AI Spend Cap, Dead Non-Product Image Gate & Duplicate `/api/extract` Route
- **Priority:** `P2`
- **Existing Behavior:** `POST /api/scans`, `POST /api/extract`, `POST /api/shares`, and `POST /api/feedback` have **zero** `checkClientRateLimit` protection; `/api/extract` has **zero** body size cap; `DAILY_AI_SPEND_CAP_USD` (`.env.example:111`) and `prisma.extractionLog` (`schema.prisma:244`) are completely unimplemented; `scans/route.ts:208` (`if (!extracted)`) is dead code because `parsePackText('{}')` always returns an object; `ManufacturerVerificationAdapter` (`line 85`) and `Gs1TraceabilityProvider` (`line 248`) omit `allowedHosts` in `fetchWithRetry`; `events/route.ts:58` uses a hardcoded fallback HMAC salt if `PSEUDONYMOUS_HASH_SECRET` is unset.
- **Expected Behavior:** Enforce IP rate limits (`10/min` OCR, `15/min` shares, `10/min` feedback), body size caps (`<= 4 MB` scans, `<= 64 KB` JSON routes), Redis daily AI spend counter + `ExtractionLog` recording, explicit `isProductPackaging: boolean` / `isReadable: boolean` schema fields rejecting non-product/blank photos (`422`), partner URL hostname allowlisting, and consolidated single OCR service module.
- **Evidence from Repository:** `src/app/api/extract/route.ts:12–62`, `src/app/api/scans/route.ts:20–97, 206–219`, `src/app/api/shares/route.ts:55`, `src/app/api/events/route.ts:58`, `src/domain/providers/manufacturer-verification-provider.ts:85`, `src/domain/providers/gs1-traceability-provider.ts:248`.
- **Affected Files / Modules:** `src/lib/ocr/gemini-extractor.ts` (new shared service), `src/app/api/scans/route.ts`, `src/app/api/extract/route.ts`, `src/app/api/shares/route.ts`, `src/app/api/events/route.ts`, `src/lib/server/verification-cache.ts`.
- **Dependencies:** Upstash Redis configuration (`ENVIRONMENT_AND_RELEASE_READINESS.md`).
- **Proposed Remediation:** Consolidate Gemini Vision calls into one rate-limited, spend-capped service writing `ExtractionLog` and checking `isProductPackaging`; enforce `checkClientRateLimit` and byte caps across all public `POST` handlers.
- **Acceptance Criteria:** 11th OCR request/min from one IP returns `HTTP 429`; non-product photo returns `422 NON_PRODUCT_IMAGE`; tripping `DAILY_AI_SPEND_CAP_USD` returns `503` with `canFallbackToManual: true`.
- **Risk if Unresolved:** Trivial bot flood can exhaust Gemini API billing in minutes; non-product images pass straight into verification.

---

### `GAP-P2-04`: Orchestrator Bypasses (`PATCH /api/scans/[id]/confirm`, `GET /api/lookup`) & Unverified Hardcoded Links in `/report`
- **Priority:** `P2`
- **Existing Behavior:** `PATCH /api/scans/[id]/confirm` calls `findRegistryRecord` (losing DB timeout state!) and `evaluateVerdict` directly without `VerificationOrchestrator`; `GET /api/lookup` queries `repository.ts` directly; `/report` (`lines 116–132`) hardcodes `nafdac@nafdac.gov.ng`, `https://primus.nafdac.gov.ng/`, and `0700-1-623322` instead of `officialSources.ts`, and `/api/feedback` (`line 44`) discards reports after `console.info`.
- **Expected Behavior:** Route all verification paths through `VerificationOrchestrator` (retiring or delegating `/api/lookup` and `/api/scans/[id]/confirm`), render `/report` destinations exclusively from `getVerifiedOfficialSources()` filtered by category, and verify `alerts` / `mas` / `prascor-sms` URLs in `officialSources.ts` via manual owner browser check.
- **Evidence from Repository:** `src/app/api/scans/[id]/confirm/route.ts:84–105`, `src/app/api/lookup/route.ts:42–53`, `src/app/report/page.tsx:112–135`, `src/app/api/feedback/route.ts:43–55`, `src/data/officialSources.ts:107, 119, 154`.
- **Affected Files / Modules:** `src/app/api/scans/[id]/confirm/route.ts`, `src/app/api/lookup/route.ts`, `src/app/report/page.tsx`, `src/data/officialSources.ts`.
- **Dependencies:** Manual owner browser check of `officialSources.ts` URLs (`Track C.1`).
- **Proposed Remediation:** Delegate `confirm` to `VerificationOrchestrator.verify()`, deprecate unused `GET /api/lookup`, and replace hardcoded JSX links in `/report` with `getVerifiedOfficialSources().filter(s => s.kind === 'report')`.
- **Acceptance Criteria:** Zero hardcoded `nafdac.gov.ng` contact links remain in `src/app/report/page.tsx`; `100%` of consumer verification API routes invoke `VerificationOrchestrator`.
- **Risk if Unresolved:** Split brain between API routes and display of unverified/outdated regulatory hotlines (`0700` vs verified `0800`).

---

## 4. `P3` — Consumer Experience, Cleanup & Usability Gaps

### `GAP-P3-01`: Result Screen Information Hierarchy, Structured *"What We Checked"* Breakdown, Legacy Route Cleanup & Manual Form UX
- **Priority:** `P3`
- **Existing Behavior:** `/result` renders NAFDAC and barcode cards separately without a unified 5-family *"What we checked"* status table (`Matched` / `Conflict` / `Not applicable` / `Not checked` / `Source unavailable`); `/review/enter` displays two submit buttons (`lines 208, 400`); orphaned confirmation-wall routes (`/review/confirm`, `/review/medicine`, `/result/alert`, `/result/number-problem`, `/result/unconfirmed`) remain accessible; `playwright.config.ts:11` uses `NEXT_PUBLIC_APP_URL` instead of `NEXT_PUBLIC_SITE_URL`; `package.json:19` points to missing `eval/run-eval.mjs`.
- **Expected Behavior:** Implement the 8-block `/result` hierarchy (`CONSUMER_EXPERIENCE.md` §3), streamline `/review/enter` to a single primary submit action with collapsible optional details, redirect legacy confirmation sub-routes cleanly to `/result` or `/review/enter`, align `NEXT_PUBLIC_SITE_URL`, and add the offline evaluation runner script.
- **Evidence from Repository:** `src/app/result/page.tsx:363–905`, `src/app/review/enter/page.tsx:207–408`, `src/app/review/confirm/page.tsx`, `playwright.config.ts:11`, `package.json:19`.
- **Affected Files / Modules:** `src/app/result/page.tsx`, `src/app/review/enter/page.tsx`, `src/app/review/**`, `src/app/result/**`, `playwright.config.ts`.
- **Dependencies:** `GAP-P1-01`, `GAP-P1-02`.
- **Proposed Remediation:** Componentize `SafetyPlaneBanner`, `WhatWeCheckedCard`, and `CategoryAttributionBar` on `/result`; clean up `/review/enter` and legacy routes.
- **Acceptance Criteria:** Single primary filled button per screen (`ds:grid` + component tests pass); every result screen shows all 5 evidence families with source name, status, and date.
- **Risk if Unresolved:** Cluttered manual entry form and incomplete transparency into which checks ran vs. were unavailable.

---

### `GAP-P3-02`: Bilingual English (`en`) & Nigerian Pidgin (`pcm`) Runtime Wiring
- **Priority:** `P3`
- **Existing Behavior:** `src/i18n/request.ts:4` hardcodes `locale = 'en'`, no language toggle exists in `Header` / `AppShell`, and JSX pages render hardcoded English strings rather than `en.json` / `pcm.json` message keys.
- **Expected Behavior:** Wire cookie/session locale selection (`en` default; `pcm` selectable once native-speaker review passes `POL-03` / `RG-05`) and move outcome, safety, and limitation templates into translation dictionaries.
- **Evidence from Repository:** `src/i18n/request.ts:1–10`, `src/messages/en.json`, `src/messages/pcm.json`.
- **Affected Files / Modules:** `src/i18n/request.ts`, `src/components/layout/Header.tsx`, `src/messages/en.json`, `src/messages/pcm.json`, `src/app/result/page.tsx`.
- **Dependencies:** Finalized `PO-DEC-01`/`02` English strings + two independent native-speaker Pidgin sign-offs (`POL-03`).
- **Proposed Remediation:** Keep `en` as default for initial pilot launch unless `pcm` strings pass native review; extract hardcoded verdict/safety copy into `src/messages/en.json` keys so `pcm` unlocks cleanly upon sign-off.
- **Acceptance Criteria:** Zero unreviewed machine-translated Pidgin medical/regulatory copy is exposed; `copy-audit.test.ts` scans both `en.json` and `pcm.json` for prohibited words.
- **Risk if Unresolved:** Culturally inaccurate Pidgin or duplicated hardcoded copy across `/result` and `/shares/[token]`.

---

## 5. `P4` — Post-Pilot Category & Platform Expansion Gaps

### `GAP-P4-01`: Non-Pilot Category Profiles, Register Routing (`herbal`/`device` `UM-02`), `Alert.alertNumber` Authority Scoping (`TD-04`) & TrueLabel Business
- **Priority:** `P4` *(Explicitly deferred until after narrowed `Phase G.1` pilot validation)*
- **Existing Behavior:** `src/data/officialSources.ts:45–55` places `device` and `herbal` in `NON_DRUG_CATEGORIES` (`napams`) despite Greenbook listing herbals/devices (`UM-02`); `cosmetic` and `toothpaste` have `registerCoverageConfirmed: false`; `household` has no biocide-vs-cleaner split (`UM-04`); `electronics` has no schema representation (`TD-02`) or SON/NCC adapters; `Alert.alertNumber` (`schema.prisma:179`) is globally `@unique` without `authority` scoping (`TD-04`); TrueLabel Business KYB/SKU/serial APIs do not exist.
- **Expected Behavior:** Unlock Wave 1B (`water`, `herbal`, `device`), Wave 2 (`cosmetic`, `toothpaste`, NAFDAC biocides), Wave 3 (`electronics`, general `household` with `NAFDAC = Not applicable`), and Wave 4 / Phase F (`other`, TrueLabel Business, licensed GS1/MAS/NAFDAC syncs) sequentially only after their respective research, schema, and permission gates pass.
- **Evidence from Repository:** `src/data/officialSources.ts:45–98`, `prisma/schema.prisma:42–53, 179`, `src/domain/providers/manufacturer-verification-provider.ts`.
- **Affected Files / Modules:** `src/data/officialSources.ts`, `src/domain/classification/category-profiles.ts`, `prisma/schema.prisma` (Wave 3/Phase F migrations), `src/domain/providers/*`.
- **Dependencies:** `Gate G1-Pilot-Launch`, `UM-02`, `TD-02`, `TD-04`, `PO-DEC-08`, `POL-02` (`EP-01`..`06`).
- **Proposed Remediation:** Keep held outside pilot with clear user-facing pilot-scope messaging; resolve each wave behind dedicated feature/profile gates per [`IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md).
- **Acceptance Criteria:** Non-pilot categories never produce false discrepancies or unverified positive claims during the initial pilot, and unlock individually only upon passing wave exit gates.
- **Risk if Unresolved:** Prematurely launching unvalidated categories erodes consumer trust during the initial pilot.
