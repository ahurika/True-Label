# TrueLabel Engineering Roadmap (Phases B Through G)

> **Document Role:** Sequenced Delivery Plan, Dependencies, Affected Code Areas, Acceptance Criteria & Product Owner Gates  
> **Baseline:** Branch `feat/consumer-verification-overhaul` (HEAD `b4e22e8` + accepted Phase A / A.2 integrity corrections)  
> **Cross-References:** [`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md) · [`DATA_SOURCE_STRATEGY.md`](./DATA_SOURCE_STRATEGY.md) · [`EVIDENCE_DATA_MODEL.md`](./EVIDENCE_DATA_MODEL.md) · [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md)

---

## 1. Reconciled Eight-Workstream Delivery Sequence

Phase B.2 separates **product decisions, research/permissions, two-person seed curation, additive schema evolution, backend reliability, consumer UX, narrowed pilot validation, and broader category expansion** so urgent serverless fixes never block on external regulatory emails, and unapproved external integrations are never assumed:

```mermaid
flowchart TD
    W1["1. Documentation & Product Decisions (Phase B / B.1 / B.2 -> Gate B-Exit)"]
    W2["2. Research & Permission Checks (Phase C.1: Manual Portal Verification & Non-Binding Enquiries)"]
    W3["3. Data Preparation & Human Review (Phase C.2: 150-250 Two-Person Audited Pilot Seed Records)"]
    W4["4. Simplified Additive Schema Evolution (Phase D.1: RegistryRecord, Alert, ShareRecord on Neon Preview)"]
    W5["5. Backend & Persistence Implementation (Phase D.2: Redis Scan + Neon Share, 4-Tier Classifier, 4-Outcome Engine)"]
    W6["6. Consumer Experience Implementation (Phase E.1a: Safety Hero Override, Records Match UI, Category Switcher)"]
    W7["7. Narrowed Pilot Validation (Phase G.1: medicine + food + bottled/canned beverage Field Evaluation)"]
    W8["8. Broader Category & Business Expansion (Waves 1B-4 & Phase F: Water/Herbal/Device, Cosmetics, Electronics, Business)"]

    W1 --> W2 & W3 & W4
    W4 --> W5 --> W6 --> W7
    W2 & W3 --> W7
    W7 --> W8
```

---

## 2. Reconciled Category Rollout Order (`PO-DEC-03` & `PO-DEC-10`)

1. **Initial Pilot (`Phase E.1a` / `Phase G.1` — `PO-DEC-03`):**
   - **Included:** **Human pharmaceutical medicines (`medicine`)**, **Packaged foods (`food`)**, and **Bottled and canned beverages (`beverage`)**.
   - **Explicitly Held Outside Initial Pilot:** **Herbal products (`herbal`)**, **Medical devices (`device`)**, and **Sachet water** (each held until independent evidence-coverage and physical OCR validation pass dedicated exit gates).
   - **Uneven Coverage Reality Across the Three Pilot Categories:** The pilot **must not** assume `medicine`, `food`, and `beverage` have equally reliable live regulatory coverage:
     - *Live automated NAFDAC APIs are disabled across all three (`NAFDAC_LIVE_LOOKUP = false`).*
     - For `medicine`, NAFDAC Greenbook (`greenbook.nafdac.gov.ng`) supports consumer handoff search by **both** NRN and drug/active-ingredient name, and participating packs offer manual MAS SMS checks.
     - For `food` and `beverage`, NAFDAC NAPAMS (`registration.nafdac.gov.ng/Home#verify`) supports **exact NRN handoff lookup only** (zero name search), and `beverage` legacy NRN prefixes require manual sample verification during Phase C.1 before pilot sign-off.
     - Therefore, the initial pilot relies on **150–250 two-person human-audited seed records** (`PO-DEC-07`) for automatic local matches plus `OfficialCheckCard` handoffs for unseeded items, and **must never be described as comprehensive coverage of the Nigerian market**.
2. **Post-Pilot Expansion Waves (`PO-DEC-10` — Long-Term Vision Preserved):**
   - **Wave 1B:** Validated Bottled Water, Validated Herbals (`herbal`), Validated Medical Devices (`device`), and (only if LDPE OCR benchmarks pass) Sachet Water.
   - **Wave 2 (`Phase E.2`):** Beauty & Personal Care (`cosmetic`, `toothpaste`) + NAFDAC-Regulated Household Biocides.
   - **Wave 3 (`Phase E.3`):** Electronics & Electrical Products (`electronics`, where NAFDAC and shelf-life expiry are `Not applicable`) + Non-Biocide Household Goods.
   - **Wave 4 (`Phase F`):** Other Packaged Consumer Goods (`other`) + **TrueLabel Business** manufacturer/distributor onboarding and serialized item authentication.

---

## 3. Detailed Phase Specifications & Explicit Exit Criteria

---

### Phase B / B.2 — Product Strategy, Consistency Review & Reconciliation (Current Phase — Documentation Only)
- **Objective:** Reconcile all 13 strategy documents with `PHASE_B1_CONSISTENCY_REVIEW.md` and `PO-DEC-01`..`PO-DEC-10` without modifying any code, schema, seeds, or config.
- **Scope:** Documentation-only updates under `docs/product-strategy/` + `PHASE_B2_RECONCILIATION_REPORT.md`.
- **Deliverables:** Reconciled 13 specification files + preserved `PHASE_B1_CONSISTENCY_REVIEW.md` + `PHASE_B2_RECONCILIATION_REPORT.md`.
- **Exit Criteria & Approval Gate (`Gate B-Exit`):**
  1. Product Owner signs off on the reconciled 13-document package.
  2. Product Owner resolves pending decision `PO-DEC-06` (batch-omitted recall prompt behaviour) and authorizes Phase C/D commencement.

---

### Track C.1 — Research, Manual Portal Verification & Non-Binding Permission Checks
- **Objective:** Validate external portal assumptions manually and, **only where separately authorized by the Product Owner**, send non-binding regulatory/GS1 enquiries without assuming API access.
- **Scope:**
  1. Manual browser checks (`DR-002` runbook) on: (a) sample `beverage` NRN prefixes on NAPAMS; (b) `alerts` and `mas` URLs currently `"UNVERIFIED"` in `src/data/officialSources.ts`; and (c) candidate post-pilot portals (`cosmetic`, `herbal`, `device`, `mancap.son.gov.ng`, `ncc.gov.ng`).
  2. Prepare (do not send without explicit PO authorization) written read-only sync/API enquiries to NAFDAC (`napamssupport@nafdac.gov.ng`, `nafdac@nafdac.gov.ng`) and an exploratory commercial/membership enquiry to GS1 Nigeria (`enquiries@gs1ng.org` per `PO-DEC-08` — **zero assumed API entitlement, zero authorized spend**).
- **Files / System Areas Affected:** `docs/product-governance/DECISION_REGISTER.md`, `docs/research/` (and `src/data/officialSources.ts` in Phase D/E once verified dates exist).
- **Out of Scope:** Automated scraping, live NAFDAC probes, commercial commitments, or blocking Phase D reliability fixes on external replies.
- **Testing & Exit Criteria (`Gate C1-Exit`):** Every URL scheduled for consumer display in the pilot has an owner-verified ISO date (`<= 90 days`) and logged field observation in `DECISION_REGISTER.md`; unverified portals remain excluded (`UNVERIFIED`).

---

### Track C.2 — Pilot Seed Data Preparation & Two-Person Human Review (`PO-DEC-03` & `PO-DEC-07`)
- **Objective:** Build an auditable **150–250 record pilot dataset** covering high-frequency Nigerian `medicine`, `food`, and bottled/canned `beverage` products plus active NAFDAC public recalls.
- **Scope:**
  1. Define the two-person review SOP (`Curator` != `Independent Verifier`; zero auto-promotion of uncertain records).
  2. Populate all 9 mandatory provenance attributes per record (source, URL/location, `retrievedAt`, `verifiedAt`, auditable `verifiedBy`, status/eligibility, mapped identity evidence, `90-day` refresh/expiry policy, `changeHistory`) plus retraction/correction procedures (`EVIDENCE_DATA_MODEL.md` §3.3).
- **Prerequisites:** `Gate B-Exit` + `Phase D.1` schema readiness for `changeHistory` / `ongoing_renewal`.
- **Out of Scope:** Automated bulk harvesting; seeding `herbal`, `device`, or `sachet water` as production-eligible pilot records.
- **Testing & Exit Criteria (`Gate C2-Exit`):**
  1. `150–250` pilot records and initial recall alerts pass `validateRegistryRecordProvenance` and `validateAlertProvenance` in `NODE_ENV=production`.
  2. `100%` of production-eligible rows carry two distinct accountable human audit identities (`curator` + `verifier` in `changeHistory` / `verifiedBy`) and `0` synthetic or unreviewed rows have `isProductionEligible: true`.

---

### Phase D.1 — Simplified Additive Schema Evolution (`PO-DEC-04`)
- **Objective:** Apply the minimal, non-destructive Prisma schema extensions required for the narrowed pilot (`medicine`, `food`, `beverage`), the four-outcome model, `ongoing_renewal`, normalized NRN indexing, and durable `ShareRecord` storage—without duplicating existing tables or adding premature irreversible enum values.
- **Scope:**
  1. Add `ongoing_renewal` to `enum RegistryStatus` (`TD-03` confirms whether any additional portal statuses exist before adding more literals); extend `enum Verdict` additively (`item_verified`, `documentary_match`, `discrepancy_detected`, `unable_to_verify`) while keeping all 4 legacy `Verdict` values intact (`TD-01`). **Defer `electronics` `enum Category` addition to Wave 3 (`TD-02`)** because all three initial pilot categories already exist in `enum Category`.
  2. Extend `RegistryRecord` additively (`normalizedRegistrationNumber`, `authority`, `identifierScheme`, `changeHistory`); extend `Alert` additively (`authority`, `alertStatus`, `severity`, `isProductWideRecall`, `affectedGtins`, `affectedModelNumbers` — noting `TD-04` authority-scoped `alertNumber` uniqueness before Wave 3); extend `ShareRecord` additively (`safetyAlertState`, `verdictPayload`).
  3. Explicitly **exclude** redundant/premature tables (`CanonicalProduct`, `ProductIdentifier`, `AlertAffectedTarget`, `VerificationEvidenceSnapshot`, `IngestionSyncRun`, `AlertIngestionStaging`).
- **Prerequisites:** Phase A/A.2 committed cleanly; `Gate B-Exit` + explicit approval of `TD-01`/`TD-03` mappings + technical validation on an isolated Neon Preview branch via `DIRECT_URL`.
- **Files Likely Affected:** `prisma/schema.prisma`, `prisma/migrations/*`.
- **Testing & Exit Criteria (`Gate D1-Exit`):** `npx prisma validate` passes; `prisma migrate deploy` succeeds cleanly on Neon Preview with zero data loss; forward-safe application rollback verified; Product Owner approves migration before any Production DB execution.

---

### Phase D.2 — Backend Reliability, Deterministic Classification & Decision Engine (`PO-DEC-01`, `02`, `05`, `09`)
- **Objective:** Remediate volatile in-memory scan/share state, implement retention purge jobs, unify orchestrator routing, enforce 8-state provider availability separation, and implement the 4-tier category classifier and 4-outcome + 3-state safety engine.
- **Scope:**
  1. **Persistent State & Retention Remediation (`PO-DEC-09` — Priority 1):** Move `src/lib/server/scan-store.ts` to Upstash Redis (`30m` default `EX 1800`, stripping `rawTextExcerpt` per `TD-05`), move `src/lib/server/share-store.ts` to Neon `ShareRecord` (`30d` default `expiresAt`, `SHA-256` token hash), and implement an authenticated daily Vercel Cron purge job covering expired `ShareRecord` rows and bounded `VerificationAudit` retention (configured once `POL-01` `90-day` proposed operational window receives policy/legal sign-off).
  2. **Orchestrator Consolidation:** Route `PATCH /api/scans/[id]/confirm` and `GET /api/lookup` (or retire `/api/lookup`) through `VerificationOrchestrator`; wire `/report` strictly to `officialSources.ts`.
  3. **Deterministic Category Classifier (`PO-DEC-05`):** Implement 4-tier precedence (DB match -> statutory syntax/context -> user confirmation -> AI hint); remove `\bml\b` medicine heuristic from `pack-parser.ts`; keep `ambiguous/unclassified` distinct from `other` (`UM-05`) and return `categoryConfirmationRequired` when ambiguous.
  4. **Decision & Three-State Safety Engines (`PO-DEC-01`, `PO-DEC-02`, Safeguards A & D):** Implement `Verified`, `Records match — pack not authenticated`, `Discrepancy detected`, and `Unable to verify`, 8-state provider response handling, category dimension applicability (`Required`/`Optional`/`Not applicable`/`Unknown`/`Unavailable`), and 3-state safety availability (`active_safety_alert` vs. `no_matching_alert_in_checked_index` vs. `safety_source_unavailable` / `safety_check_inconclusive`, incorporating `PO-DEC-06` once confirmed).
- **Prerequisites:** `Gate D1-Exit` + `PO-DEC-06` resolution.
- **Files Likely Affected:** `src/lib/server/scan-store.ts`, `src/lib/server/share-store.ts`, `src/lib/db/repository.ts`, `src/lib/ocr/pack-parser.ts`, `src/domain/*`, `src/app/api/*`.
- **Testing & Exit Criteria (`Gate D2-Exit`):** `100%` branch coverage on 4-outcome rules, alert hero-suppression rules, 8-state provider outage isolation (`source_unavailable` never yields negative verdict or *"no recall"*), category precedence, and simulated serverless cold-start persistence of scans and shares.

---

### Phase E.1a — Consumer Experience Implementation for Narrowed Pilot
- **Objective:** Align `/scan`, `/review/enter`, `/result`, `/shares/[token]`, and `/report` with the reconciled four-outcome model, hero-overriding safety alerts, and inline category correction.
- **Scope:**
  1. Distinct visual and copy treatment for `Verified` vs. `Records match — pack not authenticated` (with permanent copied-identifier warning) vs. `Discrepancy detected` vs. `Unable to verify`.
  2. Active `Safety alert` hero suppression of positive badges (`PO-DEC-02`) while keeping registration/authentication findings visible in *"What we checked"*.
  3. Ambiguous-category prompt + inline `Checked as: [Category] · Change` pill on `/result` (`PO-DEC-05`), plus clear pilot-exclusion messaging when a user scans `herbal`, `device`, or `sachet water`.
  4. Evidence-backed copy audit (`Safeguard E`) in `en.json` and native-speaker-reviewed `pcm.json`.
- **Prerequisites:** `Gate D2-Exit`.
- **Files Likely Affected:** `src/app/result/page.tsx`, `src/app/review/enter/page.tsx`, `src/app/shares/[token]/page.tsx`, `src/app/report/page.tsx`, `src/components/verdict/*`, `src/messages/*`.
- **Testing & Exit Criteria (`Gate E1a-Exit`):** Playwright E2E across all 4 primary outcomes, active recall hero override, `OfficialCheckCard` handoff -> `Records match — pack not authenticated`, inline category change, share persistence, WCAG 2.2 AA contrast/keyboard checks, `ds:grid`, and `copy-audit.test.ts` (`0` prohibited claims).

---

### Phase G.1 — Narrowed Initial Pilot Validation & Launch Gate (`medicine`, `food`, Bottled/Canned `beverage`)
- **Objective:** Validate real-world accuracy, latency, and shopper comprehension across the three pilot categories before public release or broader category expansion.
- **Scope:**
  1. Benchmark physical Nigerian retail samples of `medicine`, `food`, and bottled/canned `beverage` (clear packs, low-light images, copied-NRN lookalikes, unit-mismatched strengths, expired 6-digit codes, recalled batches, prompt-injection labels, and simulated DB/alert-source outages).
  2. Measure actual p50/p95 latency on Nigerian 3G/4G networks against the proposed `< 500 ms` local verify and `< 6.0 s` OCR engineering targets (`Safeguard F`).
  3. Moderated user comprehension testing confirming `>= 80%` of shoppers understand that `Records match — pack not authenticated` does **not** prove physical genuineness and that `Unable to verify` is **not** a negative accusation.
- **Prerequisites:** `Gate C1-Exit` + `Gate C2-Exit` (`150–250` audited seed records) + `Gate E1a-Exit`.
- **Testing & Exit Criteria (`Gate G1-Pilot-Launch`):** Ratio-reported benchmark gates met ($k$ of $n$), `0` false `Verified` claims, `0` positive hero badges on active recalls, `0` PII/image/PIN leaks, and formal Product Owner Go/No-Go approval for pilot launch.

---

### Post-Pilot Expansion Phases (`Waves 1B–4` & `Phase F` — Long-Term Vision `PO-DEC-10`)
- **Phase E.1b (Wave 1B — Bottled Water, Herbals, Devices, Sachet Water):** Each category unlocks independently only after its dedicated NAPAMS/Greenbook coverage audit, sub-category rules (non-`mg` herbals, device identifiers), and physical pack OCR benchmarks pass standalone exit reviews.
- **Phase E.2 (Wave 2 — `cosmetic`, `toothpaste`, NAFDAC Household Biocides):** Unlocks after manual NAPAMS cosmetic/biocide verification (`RG-01`) and curated banned-substance alert seeding.
- **Phase E.3 (Wave 3 — `electronics` & Non-Biocide `household`):** Unlocks after `NAFDAC = Not applicable` & `Expiry = Not applicable` profiles, validated SON/NCC handoff/records, and FCCPC electronics recalls pass E2E testing (with zero hard dependency on unapproved GS1 API access).
- **Phase F (Wave 4 & TrueLabel Business):** Introduces `CanonicalProduct` / `BusinessOrganization` KYB onboarding, brand SKU catalogues, hosted/webhook item serialization (`Verified`), human-co-signed brand withdrawal notices, and contracted MAS/GS1 integrations where commercial agreements close.
