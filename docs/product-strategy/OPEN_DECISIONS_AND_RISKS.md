# Phase B Reconciled Decision Register, External Dependencies & Risk Register

> **Document Role:** Authoritative Reconciled Register of `PO-DEC-01` Through `PO-DEC-10`, Unconfirmed External Permissions, Research Gaps & Technical Risks  
> **Governance Rule:** Decisions marked **`pending`** or **`deferred`** must **never** be treated as approved or implemented prematurely. Zero external contact or commercial spend is authorized by this document.  
> **Cross-References:** [`PHASE_B1_CONSISTENCY_REVIEW.md`](./PHASE_B1_CONSISTENCY_REVIEW.md) · [`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md) · [`EVIDENCE_DATA_MODEL.md`](./EVIDENCE_DATA_MODEL.md) · [`ENGINEERING_ROADMAP.md`](./ENGINEERING_ROADMAP.md)

---

## 1. Reconciled Product-Owner Decision Register (`PO-DEC-01` Through `PO-DEC-10`)

Every decision below incorporates all nine mandatory governance attributes (Decision ID, Exact Statement, Status, Product Rationale, Technical Implications, Affected Documents, Dependencies, Risks, and Required Future Approval):

### `PO-DEC-01` — Four-Outcome Primary Verification Model
- **Exact Decision Statement:** Replace the three-outcome primary model with four mutually exclusive primary outcomes—(1) `Verified` (physical item passed a valid, applicable, current authorised item-level authentication mechanism + product identity & applicable regulatory checks), (2) `Records match — pack not authenticated` (available product identity and applicable regulatory records match without physical item authentication; permanently communicates that identifiers and packaging details can be copied and is never visually or semantically confused with `Verified`), (3) `Discrepancy detected` (reliable evidence reveals a meaningful conflict, mismatch, invalid status, or problem), and (4) `Unable to verify` (available evidence is insufficient, unavailable, stale, ambiguous, or inconclusive, distinguishing missing evidence from negative findings)—while keeping `Safety alert` independent.
- **Status:** **`approved in principle`**
- **Product Rationale:** Delivers clear, honest everyday utility on non-serialized foods, beverages, and OTC medicines (and completed `OfficialCheckCard` handoffs) without falsely claiming physical authenticity or forcing 100% of unserialized items into `Unable to verify`.
- **Technical Implications:** Requires distinct outcome enum/type values (`item_verified`, `documentary_match`, `discrepancy_detected`, `unable_to_verify`), separate UI tokens/icons so `Records match` never looks like `Verified`, and additive compatibility mapping onto Prisma `ShareRecord.verdict` / `Event.verdict`.
- **Affected Documents:** `PRODUCT_STRATEGY.md`, `PRODUCT_REQUIREMENTS.md`, `EVIDENCE_TAXONOMY.md`, `VERIFICATION_DECISION_MODEL.md`, `CONSUMER_EXPERIENCE.md`, `EVIDENCE_DATA_MODEL.md`, `SYSTEM_ARCHITECTURE.md`, `BUSINESS_PLATFORM_STRATEGY.md`, `ENGINEERING_ROADMAP.md`.
- **Dependencies:** `PO-DEC-02` (hero interaction with recalls) and `PO-DEC-04` (`ShareRecord.verdict` enum extension).
- **Risks:** Shoppers could still misread *"Records match"* as a guarantee of safety if visual distinction or copied-identifier warning prominence is weak (mitigated via permanent non-dismissible caveat and Phase G.1 comprehension testing).
- **Required Future Approval:** Final UI visual/copy review at `Gate E1a-Exit` and comprehension validation (`>= 80%`) at `Gate G1-Pilot-Launch`.

### `PO-DEC-02` — Active Safety Alerts Override Positive Hero Messaging
- **Exact Decision Statement:** An applicable active safety alert must suppress positive primary hero badges (`Verified` and `Records match — pack not authenticated`), give the safety alert top hero priority, preserve underlying registration and authentication findings in the evidence details, explain why the alert applies, distinguish exact batch/serial matches from broader product/brand/family matches, never trigger an unjustified `DO NOT USE` warning on weak/ambiguous matches, and never treat an unavailable alert source as evidence that no safety alert exists.
- **Status:** **`approved in principle`**
- **Product Rationale:** Eliminates the dangerous contradiction of displaying a reassuring `Verified` hero card on an authentic product whose specific batch is recalled for contamination or safety hazards.
- **Technical Implications:** Separates `evaluateSafety()` (`D5` across 3 explicit availability states) from `evaluateDecision()` (`D1–D4`); enforces 7-criterion alert matching (authority, `14d` freshness, brand+product specificity, batch/serial specificity, confidence, severity, `active` lifecycle status). When alert storage returns `source_unavailable`, `D5` refuses both unsupported `DO NOT USE` alarms and unsupported *"no recall exists"* claims, rendering an explicit `Safety check unavailable` warning strip while preserving underlying `D1–D4` primary findings as an independent state.
- **Affected Documents:** `PRODUCT_STRATEGY.md`, `PRODUCT_REQUIREMENTS.md`, `EVIDENCE_TAXONOMY.md`, `VERIFICATION_DECISION_MODEL.md`, `CONSUMER_EXPERIENCE.md`, `SYSTEM_ARCHITECTURE.md`, `BUSINESS_PLATFORM_STRATEGY.md`.
- **Dependencies:** `PO-DEC-06` (exact UX handling when a batch-specific alert matches by product name while pack batch is omitted).
- **Risks:** Overly broad `affectedPackNames` substring matching in legacy `repository.ts:766` could trigger false alarms if not tightened during Phase D.2.
- **Required Future Approval:** Confirmation of `PO-DEC-06` before Phase D.2 coding; QA sign-off on recall regression tests at `Gate D2-Exit`.

### `PO-DEC-03` — Narrow Initial Pilot Scope (`medicine`, `food`, Bottled/Canned `beverage`)
- **Exact Decision Statement:** Restrict the initial pilot scope strictly to human pharmaceutical medicines (`medicine`), packaged foods (`food`), and bottled/canned beverages (`beverage`); hold herbal products (`herbal`), medical devices (`device`), and sachet water outside the initial pilot until their evidence coverage and verification rules are independently assessed; plan for 150–250 human-audited records; and never describe the initial pilot as comprehensive coverage of the Nigerian market.
- **Status:** **`approved in principle`**
- **Product Rationale:** Focuses launch quality on high-frequency categories with proven verification structures while preventing smudged sachet-water ink, non-`mg` herbal compositions, or unmapped device identifiers from eroding early consumer trust.
- **Technical Implications:** Adds `isInInitialPilot` gating to `CategoryVerificationProfile`; routes pilot-excluded scans (`herbal`, `device`, `sachet water`) to honest `Unable to verify` pilot-scope disclosures; scopes initial seed curation (`Track C.2`).
- **Affected Documents:** `README.md`, `PRODUCT_STRATEGY.md`, `CATEGORY_VERIFICATION_MATRIX.md`, `VERIFICATION_DECISION_MODEL.md`, `ENGINEERING_ROADMAP.md`.
- **Dependencies:** `PO-DEC-07` (two-person seed review process) and manual NAPAMS `beverage` prefix check (`Track C.1`).
- **Risks:** Consumers will still scan excluded items (e.g., sachet water) during the pilot; UI messaging must clearly explain pilot scope without implying the scanned item is unregistered.
- **Required Future Approval:** `Gate G1-Pilot-Launch` sign-off before public pilot release; separate category exit approvals before unlocking Wave 1B (`water`, `herbal`, `device`).

### `PO-DEC-04` — Simplified Additive Schema Evolution (Subject to Technical Validation)
- **Exact Decision Statement:** Prefer additive extensions to existing Prisma models (`RegistryRecord`, `Alert`, `ShareRecord`, and enums `RegistryStatus`, `Verdict`), critically reject or defer redundant/premature proposed tables (`AlertAffectedTarget` and `VerificationEvidenceSnapshot` rejected; `CanonicalProduct`, `ProductIdentifier`, `IngestionSyncRun`, and `AlertIngestionStaging` deferred; `electronics` `enum Category` representation deferred to Wave 3 under `TD-02`), and explicitly resolve `ongoing_renewal` DB-vs-domain divergence and the non-nullable `ShareRecord.verdict` legacy enum constraint via expand-and-contract migrations.
- **Status:** **`approved in principle`** *(strictly subject to Phase D.1 technical validation & `TD-01`..`TD-04` sign-off; zero schema edits authorized in Phase B)*
- **Product Rationale:** Delivers durable share links, `ongoing_renewal` storage, normalized NRN lookups, and multi-authority readiness with minimal migration blast radius, zero three-table synchronization bugs, and zero premature irreversible Postgres enum mutations for non-pilot categories.
- **Technical Implications:** Uses `DIRECT_URL` for PostgreSQL `ALTER TYPE ... ADD VALUE`; preserves all 4 legacy `Verdict` values and 10 `Category` values for forward-safe application rollbacks (`EVIDENCE_DATA_MODEL.md` §3.2).
- **Affected Documents:** `EVIDENCE_DATA_MODEL.md`, `VERIFICATION_DECISION_MODEL.md`, `ENGINEERING_ROADMAP.md`.
- **Dependencies:** Isolated Neon Preview database branch for dry-run migration testing in Phase D.1.
- **Risks:** PostgreSQL enum additions cannot be dropped cleanly once applied; requires exact enum naming review before running `prisma migrate` even on Preview.
- **Required Future Approval:** Explicit Product Owner DDL approval at `Gate D1-Exit` after reviewing Neon Preview migration test output (and separate Production migration approval at `Gate G1-Pilot-Launch`).

### `PO-DEC-05` — Deterministic Four-Tier Category Classification
- **Exact Decision Statement:** Enforce deterministic category classification precedence—(1) reliable existing database product match, (2) recognized statutory identifier syntax and validated identifier context, (3) user-confirmed category, (4) AI-generated category suggestion—ensuring AI never silently decides regulatory rules, units like `ml` never classify a product as `medicine`, ambiguous categories require user confirmation before applying regulatory checks, and `/result` provides inline category correction.
- **Status:** **`approved in principle`**
- **Product Rationale:** Prevents OCR/LLM guesses from either excusing missing NAFDAC numbers on regulated foods/drugs or demanding NAFDAC drug rules on electronics and beverages.
- **Technical Implications:** Requires removing `\bml\b` from medicine heuristics in `src/lib/ocr/pack-parser.ts:96`, building `src/domain/classification/`, handling conflicting identifiers as discrepancies, and adding the inline category switcher on `/result`.
- **Affected Documents:** `PRODUCT_STRATEGY.md`, `PRODUCT_REQUIREMENTS.md`, `VERIFICATION_DECISION_MODEL.md`, `SYSTEM_ARCHITECTURE.md`, `CONSUMER_EXPERIENCE.md`, `ENGINEERING_ROADMAP.md`.
- **Dependencies:** Phase D.2 domain implementation and Phase E.1a UI controls.
- **Risks:** Excessive ambiguity prompts could add friction if Tier 2 statutory identifier syntax rules are too narrow; calibrate against the pilot evaluation image set.
- **Required Future Approval:** UX & benchmark review at `Gate D2-Exit` / `Gate E1a-Exit`.

### `PO-DEC-06` — Uncertain Batch Recall Matching When Pack Batch Is Omitted *(Retrieved Verbatim From Phase B.1)*
- **Exact Decision Statement (from `PHASE_B1_CONSISTENCY_REVIEW.md` §7):** *"Uncertain Batch Recall Matching (`IMP-01`): When a recall targets specific batches of a product and the user's pack batch was omitted/unreadable, show **`Recall check — enter batch number`** instead of an uncertain full `Safety alert` (unless `isProductWideRecall == true`)?"*
- **Status:** **`pending`** *(retrieved verbatim from Phase B.1; not treated as approved until explicit Product Owner confirmation)*
- **Product Rationale:** Directly implements `PO-DEC-02`'s guardrail against triggering unjustified high-confidence `DO NOT USE` warnings on weak/ambiguous matches when only specific batches of a legitimate product are recalled and the user's batch code was not captured.
- **Technical Implications:** Requires distinguishing batch-scoped recalls (`batchNumbers.length > 0 && !isProductWideRecall`) from product-wide bans (`isProductWideRecall == true`), and rendering an inline batch-entry check prompt when product identity matches a batch-scoped recall without a submitted pack batch.
- **Affected Documents:** `PHASE_B1_CONSISTENCY_REVIEW.md`, `VERIFICATION_DECISION_MODEL.md`, `ENGINEERING_ROADMAP.md`, `OPEN_DECISIONS_AND_RISKS.md`.
- **Dependencies:** `PO-DEC-02` (alert precedence) and `PO-DEC-04` (`Alert.isProductWideRecall` column).
- **Risks:** If left unresolved before Phase D.2, engineers might either over-warn on unaffected batches or under-warn when batch ink is rubbed off.
- **Required Future Approval:** **Explicit Product Owner sign-off required at `Gate B-Exit` (before Phase D.2 implementation).**

### `PO-DEC-07` — Human-Audited Seed-Record Governance & Two-Person Review Process
- **Exact Decision Statement:** Establish a strict two-person human review process (`Curator` + independent `Verifier`) for the 150–250 pilot seed records, requiring all 9 provenance attributes (authoritative source, URL/location, retrieval date, review date, auditable reviewer reference, status/eligibility, mapped identity evidence, refresh/expiry policy, and change history), prohibiting automatic promotion of unreviewed/uncertain records, and defining formal refresh, staleness (`> 90d`), correction, and soft-retraction rules.
- **Status:** **`approved in principle`** *(zero seed modifications authorized during Phase B)*
- **Product Rationale:** Solves the current `0`-eligible-record production gap (`prisma/seed.ts`) lawfully and accurately without relying on unsanctioned NAFDAC scraping.
- **Technical Implications:** Requires named accountable reviewer IDs (`DISALLOWED_REVIEWERS` enforced), `changeHistory` JSON structure, and Redis cache invalidation upon record correction or retraction (`EVIDENCE_DATA_MODEL.md` §3.3).
- **Affected Documents:** `EVIDENCE_DATA_MODEL.md`, `CATEGORY_VERIFICATION_MATRIX.md`, `ENGINEERING_ROADMAP.md`.
- **Dependencies:** Product Owner designation of the two accountable human reviewers in Track C.2.
- **Risks:** Manual curation throughput limits seed size to hundreds (not tens of thousands) of SKUs; mitigated by pairing curated top SKUs with `OfficialCheckCard` handoff for long-tail products.
- **Required Future Approval:** Reviewer roster & audited dataset sign-off at `Gate C2-Exit`.

### `PO-DEC-08` — GS1 Nigeria Commercial/Membership Enquiry Only (Zero Assumed API Entitlement)
- **Exact Decision Statement:** Treat GS1 Nigeria (`Verified by GS1` / `Scan2Verify`) strictly as a future exploratory commercial/membership enquiry with zero assumed API entitlement, zero assumed consumer-app query permission, and zero authorized external contact or financial commitment in Phase B.
- **Status:** **`pending`** *(exploratory future action only; not approved for outreach or spend without separate PO authorization)*
- **Product Rationale:** Prevents architectural lock-in to an unverified paid commercial membership whose terms for consumer-facing third-party barcode verification in Nigeria are unconfirmed.
- **Technical Implications:** Local Modulo-10 GTIN & GS1 AI parsing (`structure_valid`) remains active (`1. Implemented and usable`); remote GS1 ownership checks are classified `3. Requires permission or commercial agreement`, and Wave 3 (`electronics`) is designed to function cleanly even if GS1 API access is never licensed.
- **Affected Documents:** `DATA_SOURCE_STRATEGY.md`, `CATEGORY_VERIFICATION_MATRIX.md`, `ENGINEERING_ROADMAP.md`, `OPEN_DECISIONS_AND_RISKS.md`.
- **Dependencies:** Separate Product Owner authorization before contacting `enquiries@gs1ng.org`.
- **Risks:** Without remote GS1 company-prefix lookup, barcode checks only catch invalid check digits (`structure_valid`), not stolen barcodes from another company unless the SKU is in TrueLabel's audited records.
- **Required Future Approval:** Explicit Product Owner outreach authorization in Track C.1, followed by separate commercial/budget sign-off if terms prove viable.

### `PO-DEC-09` — Persistent Scan & Share State Reliability Remediation
- **Exact Decision Statement:** Prioritize replacing volatile serverless in-memory `Map` stores (`scan-store.ts`, `share-store.ts`) with Upstash Redis for short-lived scan state (`30-minute` approved internal product default) and caching, and Neon PostgreSQL (`ShareRecord`) for durable read-only share links (`30-day` approved internal product default) alongside `VerificationAudit` (`90-day` proposed operational default pending legal/policy sign-off `POL-01`), enforcing strict TTLs, PII/`rawTextExcerpt` scrubbing (`TD-05`), `SHA-256` token hashing, and explicit outage recovery (refusing unverified positive claims and negative accusations on DB failure, returning `Unable to verify` / `HTTP 503` without volatile fallback).
- **Status:** **`approved in principle`** *(architectural design approved; implementation deferred to Phase D.2)*
- **Product Rationale:** Prevents active consumer scans and shared 30-day verification links from disappearing unpredictably across Vercel serverless cold starts and multi-instance scaling.
- **Technical Implications:** Requires Redis `EX 1800` key store in `scan-store.ts`, Prisma `ShareRecord` persistence + `verdict` enum compatibility (`PO-DEC-04`) in `share-store.ts`, and an authenticated daily cleanup cron (`EVIDENCE_DATA_MODEL.md` §4).
- **Affected Documents:** `PRODUCT_REQUIREMENTS.md`, `EVIDENCE_DATA_MODEL.md`, `SYSTEM_ARCHITECTURE.md`, `ENGINEERING_ROADMAP.md`.
- **Dependencies:** `PO-DEC-04` (`ShareRecord` schema alignment) and existing Upstash/Neon credentials.
- **Risks:** Redis outage during a scan session could interrupt `/api/scans/[id]/confirm`; mitigated by preserving client `sessionStorage` state for stateless `POST /api/verify` fallback.
- **Required Future Approval:** Phase D.2 code & staging reliability verification (`Gate D2-Exit`).

### `PO-DEC-10` — Preserve Long-Term Multi-Category Vision While Restricting Initial Pilot (& Defer Non-Pilot Enhancements)
- **Exact Decision Statement:** Preserve TrueLabel's long-term multi-category product and data architecture spanning all eight consumer product groups (including future Beauty & Personal Care, Electronics, Household, Other Packaged Goods, and TrueLabel Business brand participation), while strictly restricting the initial pilot to `medicine`, `food`, and bottled/canned `beverage` (`PO-DEC-03`) and deferring Wave 3/Phase F enhancements (such as optional monospace/slashed-zero registration-plate typography `OD-03` and human-co-signed manufacturer withdrawal workflows `OD-06`) to their respective future waves.
- **Status:** **`approved in principle`** *(strategic boundary)* / **`deferred`** *(Wave 3 typography & Phase F Business co-sign sub-items)*
- **Product Rationale:** Ensures Phase D's additive schema and category-applicability interfaces don't paint TrueLabel back into a NAFDAC-only corner, without bloating the initial pilot scope or timeline.
- **Technical Implications:** `DimensionApplicability` (`Required`/`Optional`/`Not applicable`/`Unknown`/`Unavailable`) is built into the core profile contract once, while non-pilot categories and B2B endpoints stay disabled until their phase gates pass.
- **Affected Documents:** `README.md`, `PRODUCT_STRATEGY.md`, `CATEGORY_VERIFICATION_MATRIX.md`, `BUSINESS_PLATFORM_STRATEGY.md`, `ENGINEERING_ROADMAP.md`.
- **Dependencies:** Successful completion of `Phase G.1` narrowed pilot before unlocking Waves 1B–4 or Phase F.
- **Risks:** Scope creep into Wave 2/3 features during pilot implementation; mitigated by hard `Gate G1-Pilot-Launch` exit criteria.
- **Required Future Approval:** Wave-by-wave Product Owner approval gates (`Gate E1b`, `Gate E2`, `Gate E3`, `Gate F-Exit`).

---

## 1.1 Master Governance Classification Summary (Four Mandatory Decision Buckets)

To prevent unvalidated technical proposals or pending policy questions from being misread as finalized approvals, every governance item across Phase B is classified into one of four explicit buckets:

### Bucket 1 — Product Decisions Approved in Principle
- **`PO-DEC-01` (`approved in principle`):** Four-outcome primary verification model (`Verified`, `Records match — pack not authenticated`, `Discrepancy detected`, `Unable to verify`) + independent `Safety alert` plane.
- **`PO-DEC-02` (`approved in principle`):** Confirmed active `Safety alert` suppresses positive hero badges (`Verified` / `Records match`); unavailable safety sources display an explicit `Safety check unavailable` state without inventing a recall, claiming no recall exists, or falsifying `D1–D4` findings.
- **`PO-DEC-03` (`approved in principle`):** Narrow initial pilot strictly to `medicine`, `food`, and bottled/canned `beverage` (`150–250` audited seed records); hold `herbal`, `device`, and `sachet water` outside pilot; never market pilot as comprehensive coverage.
- **`PO-DEC-05` (`approved in principle`):** Four-tier deterministic category classification (`ml` never implies `medicine`; prompt user on ambiguity; inline `/result` category switcher).
- **`PO-DEC-07` (`approved in principle`):** Two-person human seed-record audit process (`Curator != Independent Verifier`), 9 provenance attributes, zero auto-promotion, and formal refresh/staleness/retraction rules.
- **`PO-DEC-09` (`approved in principle`):** Persistent scan/share state remediation (Upstash Redis `30m` scan state + Neon PostgreSQL `30d` `ShareRecord`).
- **`PO-DEC-10` (`approved in principle` for strategic vision / `deferred` for Wave 3 & Phase F sub-items):** Preserve long-term 8-category & TrueLabel Business architecture while restricting the initial pilot.

### Bucket 2 — Product Decisions Still Pending Explicit Product Owner Resolution
- **`PO-DEC-06` (`pending` — Preserved Unchanged):** Batch-omitted recall UX when a product name matches a batch-scoped recall (`Recall check — enter batch number` vs. full `Safety alert` unless `isProductWideRecall == true`). Must be confirmed before Phase D.2 coding.
- **`PO-DEC-08` (`pending` — Preserved Unchanged):** Whether to authorize sending a non-binding exploratory commercial/membership enquiry to GS1 Nigeria (`enquiries@gs1ng.org`). Zero outreach, API entitlement, or spend is approved today.
- **`UM-02` (`pending` — Wave 1B Taxonomy Mapping):** Consumer parent-category grouping for `herbal` and `device` (*Medicines & Healthcare* vs. separate labels) and resolution of the `officialSources.ts:51–52` Greenbook-vs-NAPAMS routing discrepancy before Wave 1B.

### Bucket 3 — Technical Decisions Requiring Validation (Pre-Implementation / Neon Preview Dry-Run)
- **`PO-DEC-04` & `TD-01` (`requires Phase D.1 technical validation`):** Additive `ShareRecord.verdict` (`item_verified`, `documentary_match`, `discrepancy_detected`, `unable_to_verify`) + `ShareRecord.safetyAlertState` two-column contract (`DB-AMB-01`..`03`), validated via `DIRECT_URL` on an isolated Neon Preview branch before any Production DDL.
- **`TD-02` (`requires Wave 3 technical validation — deferred out of Phase D.1`):** Whether `electronics` should be added to PostgreSQL `enum Category` paired with `subCategory String?` (`telecom_radio` vs `passive_electrical`) or represented via a data-driven `CategoryProfile` table at Wave 3 entry (`EVIDENCE_DATA_MODEL.md` §3.2.4).
- **`TD-03` (`requires Phase D.1 validation`):** Restricting Phase D.1 `enum RegistryStatus` addition to empirically confirmed `ongoing_renewal` (preserving computed `registeredUntil` expiry semantics per `DB-AMB-04`) unless official portals confirm distinct `suspended`/`revoked` status strings.
- **`TD-04` (`requires pre-Wave-3 validation`):** Scoping `Alert.alertNumber` uniqueness by `[authority, alertNumber]` (or authority prefixing) before non-NAFDAC recall sources (`FCCPC`, `SON`, or Phase F brand recalls) are ingested.
- **`TD-05` (`requires Phase D.2 implementation check`):** Stripping `EphemeralScan.extractedData.rawTextExcerpt` (`src/lib/server/scan-store.ts:27`) before writing scan sessions to Upstash Redis, and implementing the missing `/api/cron` daily purge job.

### Bucket 4 — Policy, Legal & Operational Decisions Requiring Separate Approval
- **`POL-01` (`pending legal/privacy approval — PRD Gate G-07`):** Formal privacy/NDPA sign-off on the **proposed `90-day` operational retention window** for `VerificationAudit` / analytics (`docs/PRD.md` §15.4), plus final privacy-notice sign-off on the `30-minute` Redis scan and `30-day` `ShareRecord` product defaults and Neon PITR backup window disclosure.
- **`POL-02` (`requires separate external/commercial approval`):** Formal outreach authorization and written regulatory/commercial agreements before enabling any automated sync or live API for NAFDAC (`EP-01`..`03`), GS1 Nigeria (`EP-04` / `PO-DEC-08`), SON (`EP-05`), or MAS vendors (`EP-06`).
- **`POL-03` (`requires operational sign-off`):** Designation of the accountable two-person human reviewer roster (`Curator` & `Independent Verifier` for `PO-DEC-07`) and two native-speaker reviewers for Nigerian Pidgin (`pcm`) copy/audio (`RG-05`).
- **`POL-04` (`deferred to Wave 3 / Phase F`):** Registration-plate font migration (`DM Sans` vs `Inter` slashed zero `OD-03` / `DR-004`) and Phase F TrueLabel Business brand-withdrawal human co-sign SOP (`OD-06`).

---

## 2. External Regulatory & Partner Permissions Requiring Confirmation (`EP`)

**[Unresolved / Requires Confirmation]** None of the external integrations below may be switched on in code until written confirmation or an executed agreement is logged in `DECISION_REGISTER.md`:

| ID | External Counterparty | Specific Permission / Contract Needed | Contact Channel (Verified Where Known) | Interim Fallback While Unresolved |
|---|---|---|---|---|
| **`EP-01`** | **NAFDAC (Greenbook / Drug R&R & ICT)** | Written authorization to run a low-frequency (daily/weekly off-peak) read-only sync of the `9,219` public Greenbook medicine records into TrueLabel's local database with attribution. | `nafdac@nafdac.gov.ng` / NAFDAC R&R & ICT Directorates | `NAFDAC_LIVE_LOOKUP = false`; audited local records + `OfficialCheckCard` Greenbook browser handoff. |
| **`EP-02`** | **NAFDAC (NAPAMS Support / ICT)** | Written authorization and technical specification (API or periodic export) for packaged food, beverage, water, and cosmetic registration records. | `napamssupport@nafdac.gov.ng` (**[Verified Fact]** from `registration.nafdac.gov.ng` banner, 15 Dec 2026) | `OfficialCheckCard` NAPAMS browser handoff (`user_entered_official`) + human-audited staple records. |
| **`EP-03`** | **NAFDAC (Pharmacovigilance / Alerts)** | Confirmation permitting daily low-rate polling of `/wp-json/wp/v2/posts?categories=29` into TrueLabel's internal human-review staging queue (`AlertIngestionStaging`). | `sf.alert@nafdac.gov.ng` | Manual daily/weekly human curator monitoring of `nafdac.gov.ng/category/recalls-and-alerts/`. |
| **`EP-04`** | **GS1 Nigeria** | Active corporate membership + enterprise `Verified by GS1` API credentials (and pharmaceutical `Scan2Verify` EPCIS terms where applicable). | `enquiries@gs1ng.org`, `traceability@gs1ng.org` | Local deterministic GS1 AI (`01`/`10`/`17`/`21`) + Modulo-10 check-digit validation (`structure_valid`). |
| **`EP-05`** | **Standards Organisation of Nigeria (SON)** | Written permission / institutional ICT guidance for `MANCAP` certificate verification and `PAM` sticker consumer handoff or API integration. | `mancap2@son.gov.ng` / SON ICT Directorate | OCR recognition of printed marks + `Unable to verify` disclosure (plus verified consumer PAM/MANCAP handoff once manually browser-checked by owner). |
| **`EP-06`** | **MAS Serialization Vendors (Sproxil, mPedigree, PharmaSecure, Savanté, Kezzler)** | Bilateral commercial API contracts for in-app scratch PIN verification. | Direct vendor enterprise B2B channels | Accurate provider detection from pack text + manual consumer SMS shortcode guidance (`authenticationNotice`). |

---

## 3. Outstanding Empirical & Product Research Gaps (`RG`)

| ID | Research Gap | Concrete Action to Close (Phase C / Phase G) |
|---|---|---|
| **`RG-01`** | **NAPAMS Category Coverage for Cosmetics, Toothpaste & Household Biocides:** Currently `registerCoverageConfirmedByCategory` in `src/data/officialSources.ts:77–81` is `false` for `cosmetic`, `toothpaste`, `device`, `herbal`, and `household` pending manual owner test lookups. | Owner performs 1 manual lookup per category on `https://registration.nafdac.gov.ng/Home#verify` using real packs in hand and records exact returned fields in `DECISION_REGISTER.md`. |
| **`RG-02`** | **Unverified Official Links in `officialSources.ts` & `/report`:** `alerts` (`line 107`) and `mas` (`line 119`) in `officialSources.ts` are still marked `"UNVERIFIED"`, while `/report` hardcodes `primus.nafdac.gov.ng`. | Owner opens each URL in a browser, confirms live HTTPS landing page, sets `lastVerifiedOn` ISO date in `officialSources.ts`, and removes hardcoded links from `src/app/report/page.tsx` in Phase D. |
| **`RG-03`** | **SON `MANCAP` & NCC `Type Approval` Consumer Web UX:** Exact mobile usability, search parameters (model number vs certificate ID), and absence of blocking CAPTCHAs on `mancap.son.gov.ng` and `ncc.gov.ng` Type Approval search have not been manually tested on mobile phones. | Manual browser inspection on Android/iOS during Phase C before adding SON or NCC entries to `officialSources.ts`. |
| **`RG-04`** | **Nigerian Consumer Comprehension of `Unable to verify` (Documentary Match vs. Item-Verified):** Hypothesis that shoppers clearly understand *"Registration & label details match — physical pack not authenticated"* without either panicking or assuming contents are lab-tested. | Moderated 15–20 participant usability test across English and Nigerian Pidgin speakers in Phase E/G (`PRODUCT_STRATEGY.md` §8). |
| **`RG-05`** | **Nigerian Pidgin (`pcm`) Native Review & Audio Sign-Off:** Existing and newly proposed multi-category strings require two independent native-speaker reviews before enabling `pcm` copy/audio in production (`AGENTS.md` §13). | Schedule bilingual copy audit once `OD-01` outcome wording is finalized. |

---

## 4. Technical & Operational Risk Matrix (`TR`)

| ID | Risk Description | Likelihood | Impact | Mitigation Built Into Architecture |
|---|---|---|---|---|
| **`TR-01`** | **Counterfeiters copy both real NAFDAC NRN and real GTIN barcode onto high-grade fake packs.** | High | Critical | Never award `Verified` from NRN + GTIN + QR + OCR alone (`PO-DEC-01`); return `Records match — pack not authenticated` with permanent non-dismissible copied-identifier warning; promote `Family D` item-level authentication. |
| **`TR-02`** | **Legitimate brand updates packaging artwork or foreign contract manufacturing site, causing false `Discrepancy detected`.** | Medium | High | Separate `Applicant` from `Manufacturer` (Phase A); treat `ReferenceProduct` artwork variations as advisory unless core product identity/strength conflicts; support multi-version packaging records in TrueLabel Business (`180-day` review cycle). |
| **`TR-03`** | **Serverless cold starts drop in-memory `EphemeralScan` or 30-day `ShareRecord` receipts.** | High *(today)* | Medium | Resolved in **Phase D** (`DM-GAP-01`) by moving ephemeral scans to Upstash Redis (`EX 1800`) and durable 30-day share records to Neon `ShareRecord`. |
| **`TR-04`** | **Gemini Vision hallucination or low-light misread on curved sachets / embossed blister foil (`131026`, `0/O`, `500mg`/`500mcg`).** | Medium–High | High | Explicit 6-digit expiry disambiguation (`DR-003`), unit-aware strength parser refusing positive match on unparseable text (`inconclusive_result` -> `Unable to verify`), passive client barcode pre-decoding, and 1-tap pre-filled *Edit details* when OCR confidence is low. |
| **`TR-05`** | **Upstream regulatory portal downtime or schema drift (if scheduled sync is authorized in future).** | Medium | Medium | Decouple online consumer `/api/verify` (`< 500 ms` local Neon/Redis reads) from offline scheduled ingestion (`IngestionSyncRun` quarantine on schema validation error so corrupt syncs never overwrite last-known-good records). |
| **`TR-06`** | **Abusive traffic spikes exhausting Gemini Vision API budget or scraping TrueLabel's curated database.** | Medium | Medium | Sliding-window Upstash IP rate limits (`10/min` OCR, `30/min` verify), daily Gemini spend circuit breaker degrading cleanly to manual entry, and no bulk enumeration API endpoints. |
