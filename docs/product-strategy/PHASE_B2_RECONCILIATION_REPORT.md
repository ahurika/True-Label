# TrueLabel Phase B.2 — Product Strategy & Architecture Reconciliation Report

> **Phase:** Phase B.2 — Documentation-Only Strategy & Architecture Reconciliation *(Refined in [`PHASE_B21_FINAL_REVIEW.md`](./PHASE_B21_FINAL_REVIEW.md))*  
> **Date:** 16 December 2026  
> **Branch:** `feat/consumer-verification-overhaul` (HEAD `b4e22e8` + preserved Phase A / A.2 working tree)  
> **Historical Audit Baseline (Preserved Unchanged):** [`PHASE_B1_CONSISTENCY_REVIEW.md`](./PHASE_B1_CONSISTENCY_REVIEW.md)  
> **Implementation Status Notice:** **Documentation specification only.** None of the Phase C–G architectural proposals, schema extensions, or outcome changes documented in `docs/product-strategy/` have been implemented in runtime code or applied to any database.

---

## 1. Executive Summary

Phase B.2 reconciles all **13 Phase B product strategy and architecture specifications** in place against the critical and important findings in [`PHASE_B1_CONSISTENCY_REVIEW.md`](./PHASE_B1_CONSISTENCY_REVIEW.md) and the ten Product Owner governance items (`PO-DEC-01` through `PO-DEC-10`).

The reconciled specification resolves every cross-document contradiction identified in Phase B.1 while preserving TrueLabel's existing Next.js / TypeScript / Prisma / Neon / Upstash / Gemini Vision / Vercel technical foundation and strict non-authentication boundaries:

1. **Four-Outcome Primary Model (`PO-DEC-01`):** Replaces the overly restrictive three-outcome draft with **`Verified`**, **`Records match — pack not authenticated`**, **`Discrepancy detected`**, and **`Unable to verify`**, keeping **`Safety alert`** independent and preserving documentary utility on unserialized products without ever representing a registration number, barcode, QR code, or OCR read as proof of physical genuineness.
2. **Safety Alert Hero Precedence (`PO-DEC-02`):** Ensures active recalls suppress positive primary hero badges (`Verified` and `Records match — pack not authenticated`) while preserving underlying registration and authentication findings inside *"What we checked"*, backed by a 7-criterion alert-matching specification where `source_unavailable` never implies *"no safety alert exists"*.
3. **Narrowed Initial Pilot & Two-Person Seed Governance (`PO-DEC-03`, `PO-DEC-07`, `PO-DEC-10`):** Restricts the initial pilot strictly to **human pharmaceutical medicines (`medicine`)**, **packaged foods (`food`)**, and **bottled/canned beverages (`beverage`)** backed by **150–250 two-person human-audited seed records**, holding `herbal`, `device`, and `sachet water` outside the pilot while preserving the long-term 8-category platform vision.
4. **Simplified Additive Schema & Persistent State Priority (`PO-DEC-04`, `PO-DEC-09`):** Rejects/defers the six redundant or premature new tables from Phase B, documents exact `ongoing_renewal` and non-nullable `ShareRecord.verdict` legacy enum compatibility, and elevates replacing volatile in-memory `Map` stores (`scan-store.ts`, `share-store.ts`) with Upstash Redis (`30m`) and Neon PostgreSQL (`30d`) to Priority 1 backend reliability work.
5. **Deterministic Four-Tier Category Classification (`PO-DEC-05`) & Architectural Safeguards (`Safeguards A–F`):** Establishes strict category precedence (DB match -> statutory identifier syntax -> user confirmation -> AI hint; `ml` never implies `medicine`), 8-state provider availability separation, 5-level source readiness labels, category-specific `Required`/`Optional`/`Not applicable`/`Unknown`/`Unavailable` dimension applicability, evidence-backed claim rules, and honest separation of measured performance vs. proposed targets.

---

## 2. Decisions Incorporated (`PO-DEC-01` Through `PO-DEC-10`)

Full 9-attribute governance entries reside in [`OPEN_DECISIONS_AND_RISKS.md`](./OPEN_DECISIONS_AND_RISKS.md) §1. Decisions marked **`pending`** or **`deferred`** are **not** treated as approved:

| ID | Decision Summary | Reconciled Status | Primary Owning Specifications |
|---|---|---|---|
| **`PO-DEC-01`** | Adopt four-outcome primary model (`Verified`, `Records match — pack not authenticated`, `Discrepancy detected`, `Unable to verify`) + independent `Safety alert` & legacy `Verdict` enum mapping. | **`approved in principle`** | `VERIFICATION_DECISION_MODEL.md` §2–§3.6, `CONSUMER_EXPERIENCE.md` §3, `PRODUCT_REQUIREMENTS.md` §1.4 |
| **`PO-DEC-02`** | Confirmed active safety alert suppresses positive hero messaging (`Verified` / `Records match`), preserves `D1–D4` evidence in details, enforces 7-part matching precision, and renders an explicit `Safety check unavailable` state (preserving `D1–D4` findings without inventing recalls or claiming *"no recall exists"*) when alert sources are unreachable. | **`approved in principle`** | `VERIFICATION_DECISION_MODEL.md` §2 & §3.5, `CONSUMER_EXPERIENCE.md` §3, `EVIDENCE_TAXONOMY.md` §3 (Family E) |
| **`PO-DEC-03`** | Narrow initial pilot strictly to `medicine`, `food`, and bottled/canned `beverage` (`150–250` audited records); hold `herbal`, `device`, and `sachet water` outside pilot; never claim comprehensive market coverage. | **`approved in principle`** | `PRODUCT_STRATEGY.md` §5, `CATEGORY_VERIFICATION_MATRIX.md` §1.1–§1.2 & §4, `ENGINEERING_ROADMAP.md` §2 |
| **`PO-DEC-04`** | Prefer simplified additive extensions to `RegistryRecord`, `Alert`, `ShareRecord`, and `RegistryStatus`/`Verdict` enums (`electronics` deferred to Wave 3 under `TD-02`); reject `AlertAffectedTarget` & `VerificationEvidenceSnapshot`; defer `CanonicalProduct`, `ProductIdentifier`, `IngestionSyncRun`, & `AlertIngestionStaging`; reconcile `ongoing_renewal` and `ShareRecord.verdict` constraints (`TD-01`..`04`). | **`approved in principle`** *(subject to technical validation)* | `EVIDENCE_DATA_MODEL.md` §3.1–§3.2, `VERIFICATION_DECISION_MODEL.md` §3.6, `ENGINEERING_ROADMAP.md` (Phase D.1) |
| **`PO-DEC-05`** | Deterministic 4-tier category classification (DB match -> statutory syntax/context -> user confirmation -> AI hint); `ml` never implies `medicine`; prompt user on ambiguity; inline category switcher on `/result`. | **`approved in principle`** | `PRODUCT_REQUIREMENTS.md` §1.3, `SYSTEM_ARCHITECTURE.md` §3–§4, `CONSUMER_EXPERIENCE.md` §2.5 & §3 |
| **`PO-DEC-06`** | *Verbatim from Phase B.1:* When a recall targets specific batches of a product and the user's pack batch was omitted/unreadable, show `Recall check — enter batch number` instead of an uncertain full `Safety alert` (unless `isProductWideRecall == true`)? | **`pending`** *(requires explicit PO confirmation before Phase D.2)* | `OPEN_DECISIONS_AND_RISKS.md` §1 (`PO-DEC-06`), `VERIFICATION_DECISION_MODEL.md` §3.5, `ENGINEERING_ROADMAP.md` |
| **`PO-DEC-07`** | Two-person human review process (`Curator` != `Verifier`), 9 mandatory provenance fields, zero auto-promotion, and formal refresh/staleness/correction/soft-retraction rules for pilot seed records. | **`approved in principle`** | `EVIDENCE_DATA_MODEL.md` §3.3, `ENGINEERING_ROADMAP.md` (Track C.2) |
| **`PO-DEC-08`** | GS1 Nigeria commercial/membership enquiry only; zero assumed API entitlement, zero assumed consumer-app query right, and zero external contact or spend authorized today. | **`pending`** *(exploratory future action only)* | `DATA_SOURCE_STRATEGY.md` §1.1, §3.2 & §6, `OPEN_DECISIONS_AND_RISKS.md` §1 (`PO-DEC-08`) |
| **`PO-DEC-09`** | Priority reliability remediation replacing in-memory `Map`s with Upstash Redis (`30m` approved internal product default, stripping `rawTextExcerpt` `TD-05`) and Neon PostgreSQL (`30d` approved internal product default `ShareRecord` & `VerificationAudit` [`90d` proposed operational default pending `POL-01`]). | **`approved in principle`** *(for Phase D.2 implementation)* | `EVIDENCE_DATA_MODEL.md` §4, `PRODUCT_REQUIREMENTS.md` (`NFR-AVAIL-01`, `NFR-PRIV-01`), `ENGINEERING_ROADMAP.md` (Phase D.2) |
| **`PO-DEC-10`** | Preserve long-term 8-category & TrueLabel Business vision while restricting the initial pilot (`PO-DEC-03`) and deferring Wave 3 plate-font typography (`OD-03`) and Phase F human co-sign workflows (`OD-06`). | **`approved in principle`** *(vision)* / **`deferred`** *(Wave 3 & Phase F sub-items)* | `PRODUCT_STRATEGY.md` §5, `CATEGORY_VERIFICATION_MATRIX.md` §4, `BUSINESS_PLATFORM_STRATEGY.md` §3.4 |

---

## 3. Material Changes by Document and Section

All 13 existing Phase B documents were updated in place (`PHASE_B1_CONSISTENCY_REVIEW.md` was left 100% untouched):

1. **[`README.md`](./README.md):**
   - *Header & §1:* Updated phase metadata to Phase B.2 and reflected the narrowed initial pilot (`medicine`, `food`, bottled/canned `beverage`) within the long-term 8-category architecture.
   - *§3 (Reading Order):* Updated authoritative scope summaries across documents `04`–`12` and added references `13` (`PHASE_B1_CONSISTENCY_REVIEW.md`) and `14` (`PHASE_B2_RECONCILIATION_REPORT.md`).
2. **[`PRODUCT_STRATEGY.md`](./PRODUCT_STRATEGY.md):**
   - *§5 (`§5.1` & `§5.2`):* Split **Narrowed Initial Pilot Scope** (`medicine`, `food`, bottled/canned `beverage`, explicitly excluding `herbal`, `device`, and `sachet water` and forbidding comprehensive market-coverage claims) from **Long-Term Platform Scope**.
   - *§6 (Principles 4–6):* Reconciled principles to the 4-outcome primary model (`PO-DEC-01`), active recall hero suppression (`PO-DEC-02`), and deterministic category precedence (`PO-DEC-05`).
   - *§8 (Success Measures):* Separated proposed engineering latency targets (`< 500 ms` local verify, `< 4.0 s` scan) from unvalidated field SLOs (`Safeguard F`).
3. **[`PRODUCT_REQUIREMENTS.md`](./PRODUCT_REQUIREMENTS.md):**
   - *§1.3 (`FR-CLASS-01`..`03`):* Replaced automatic AI category trust with 4-tier deterministic precedence (`PO-DEC-05`), banned `ml` as a medicine classifier, defined ambiguous-category user prompts and conflicting-identifier handling, and added the inline `/result` category switcher.
   - *§1.4 (`FR-VERIFY-02`..`06`):* Added 5-state dimension applicability (`Safeguard D`), evidence-backed claim rules (`Safeguard E`), the 4-outcome + hero-override model (`PO-DEC-01`, `PO-DEC-02`), 8-state provider availability separation (`Safeguard A`), and `OfficialCheckCard` resolution to `Records match — pack not authenticated`.
   - *§2 (`NFR-PERF-01`..`03`, `NFR-AVAIL-01`) & §3 (`US-01`, `US-05`):* Labelled measured build size (`103–137 KB`) vs. proposed unvalidated latency targets (`Safeguard F`), and prioritized Redis/Neon persistent state (`PO-DEC-09`).
4. **[`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md):**
   - *§1 & §1.1:* Added the **Category Dimension Applicability Matrix** (`Required`, `Optional`, `Not applicable`, `Unknown`, `Unavailable`) across granular `Category` codes (`medicine`, `food`, `beverage`, `herbal`, `device`, `water`, `cosmetic`, `toothpaste`, `household`, `electronics`, `other`).
   - *§2:* Standardized category enum codes, removed unverified secondary USSD shortcodes (`*281*...`), and marked `electronics` NAFDAC & expiry as `Not applicable` (unless `EXP` is printed).
   - *§3:* Replaced previous readiness tiers with the exact **5-Level Readiness Classification (`Safeguard B`)**.
   - *§4:* Reconciled rollout waves into **Wave 1A (Narrowed Pilot)**, **Wave 1B (Post-Pilot Regulated)**, **Wave 2**, **Wave 3**, and **Wave 4**.
5. **[`EVIDENCE_TAXONOMY.md`](./EVIDENCE_TAXONOMY.md):**
   - *§1 & §4:* Updated architecture diagram and comparison matrix to the 4-outcome primary model and hero-overriding `Safety alert`.
   - *§2:* Unified MAS gateways under single canonical `SourceClassification` (`official_certification`).
   - *§3 (Families B & E):* Standardized GS1 cache/freshness (`24h` Redis / `90d` DB), incorporated 8-state provider outcome separation, required human reviewer co-sign on Phase F brand safety notices, and prohibited treating `source_unavailable` as *"no safety alert exists"*.
6. **[`DATA_SOURCE_STRATEGY.md`](./DATA_SOURCE_STRATEGY.md):**
   - *§1 & §1.1:* Added the **Master Source Readiness Classification Table (`Safeguard B`)** across all regulatory, GS1, MAS, SON/NCC, safety, and Business sources (`NAFDAC_LIVE_LOOKUP = false` preserved).
   - *§2.4 & §2.5 (SON & NCC):* Classified consumer web/USSD verification channels as `4. Research and validation required` and removed unverified `*281*...` / `*315#` USSD strings.
   - *§3.2 & §6 (GS1 Nigeria):* Reconciled with `PO-DEC-08` (future exploratory enquiry only; zero assumed API entitlement, zero authorized contact or spend).
   - *§4.1 (MAS Vendors):* Aligned to single `official_certification` source classification.
7. **[`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md):**
   - *§1 & §1.1:* Added `Safeguard D` applicability states (`Required`/`Optional`/`Not applicable`/`Unknown`/`Unavailable`) and the **8-State Provider Outcome Separation Table (`Safeguard A`)**.
   - *§2 & §3.1–§3.4:* Specified exact rules for `Verified`, `Records match — pack not authenticated` (with mandatory permanent copied-identifier caveat and distinct visual treatment), `Discrepancy detected`, and `Unable to verify`.
   - *§3.5:* Added the **7-Criterion Safety Alert Matching & Hero Override Specification** (`PO-DEC-02` & pending `PO-DEC-06`).
   - *§3.6 & §4:* Added the **Legacy `Verdict` Enum Compatibility & Evidence-Backed Language Table** (`Safeguard E`) and updated category decision tables (`Tables 4.1–4.3`).
8. **[`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md):**
   - *§2:* Framed `<= 500 ms` as a proposed engineering target rather than a measured SLO (`Safeguard F`), and updated the Mermaid topology diagram to reflect the 4-tier classifier, 8-state normalizer, 4-outcome decision engine, safety hero override, two-person seed curation, and deferred sync/Business lanes.
   - *§3 & §4:* Updated component boundaries (`Layers 3, 4, 10, 11`) and `CategoryVerificationProfile` TypeScript interface (`DimensionApplicability` per dimension + `isInInitialPilot`).
9. **[`EVIDENCE_DATA_MODEL.md`](./EVIDENCE_DATA_MODEL.md):**
   - *§2:* Aligned `EvidenceMatchOutcome` with the 8 mandatory provider states (`Safeguard A`).
   - *§3 (`§3.1` & `§3.2`):* Critically evaluated all 6 previously proposed tables (`AlertAffectedTarget` & `VerificationEvidenceSnapshot` rejected; `CanonicalProduct`, `ProductIdentifier`, `IngestionSyncRun`, & `AlertIngestionStaging` deferred), documented exact DB vs. domain enum differences (`ongoing_renewal` absent in Prisma; non-nullable `ShareRecord.verdict` legacy enum), expand-and-contract `DIRECT_URL` steps, and forward-safe application rollback rules (`PO-DEC-04`).
   - *§3.3:* Specified the **Two-Person Human-Audited Seed Process** (150–250 records, 9 attributes, `Curator != Verifier`, refresh/staleness/retraction lifecycle — `PO-DEC-07`).
   - *§4:* Specified the **Persistent Scan & Share State Reliability Architecture** comparing Upstash Redis (`30m`) and Neon PostgreSQL (`30d` `SHA-256` `ShareRecord`) across TTLs, PII minimization, security, serverless reliability, and outage recovery (`PO-DEC-09`, `Safeguard C`).
10. **[`CONSUMER_EXPERIENCE.md`](./CONSUMER_EXPERIENCE.md):**
    - *§2.5:* Added ambiguous-category user confirmation prior to regulatory checks and the inline `/result` category switcher (`PO-DEC-05`).
    - *§3:* Reconciled the 8-block `/result` hierarchy so active `Safety alert` suppresses positive `Verified` / `Records match` hero badges (`PO-DEC-02`) while keeping registration/auth details in *"What we checked"*, and clearly separated the 4 primary outcomes (`PO-DEC-01`).
    - *§4:* Added `Safeguard E` evidence-backed language prohibitions (no mystery percentages, no *"no recall exists"* when alert check failed).
11. **[`BUSINESS_PLATFORM_STRATEGY.md`](./BUSINESS_PLATFORM_STRATEGY.md):**
    - *§1, §2, §3.4 & §4:* Aligned with the 4-outcome model (`Records match` for static enrolled catalogues vs. `Verified` strictly requiring live `Family D` item authentication), active recall hero override, `5. Planned but not implemented` readiness tag, and human reviewer co-sign on voluntary brand withdrawal notices.
12. **[`ENGINEERING_ROADMAP.md`](./ENGINEERING_ROADMAP.md):**
    - *§1–§3:* Rebuilt around the **8 separated delivery workstreams** (Decisions, Research/Permissions, Two-Person Seed Curation, Additive Schema Evolution, Backend/Persistence Implementation, Consumer UX, Narrowed Pilot Validation, and Broader Category Expansion), documenting uneven regulatory coverage across `medicine`, `food`, and `beverage` and explicit exit gates (`Gate B-Exit` through `Gate G1-Pilot-Launch`).
13. **[`OPEN_DECISIONS_AND_RISKS.md`](./OPEN_DECISIONS_AND_RISKS.md):**
    - *§1 & §4:* Replaced `OD-01`..`06` with the complete 9-attribute **`PO-DEC-01` through `PO-DEC-10` Decision Register** (retrieving `PO-DEC-06` verbatim from `PHASE_B1_CONSISTENCY_REVIEW.md` as `pending`, marking `PO-DEC-08` `pending`, and keeping `PO-DEC-10` Wave 3/Phase F sub-items `deferred`), and updated `TR-01` to the 4-outcome model.

---

## 4. Important Contradictions Resolved

| Phase B.1 Finding | How Phase B.2 Resolved It Across All Documents |
|---|---|
| **`CRIT-01`:** Valid documentary & `OfficialCheckCard` handoff matches forced into `Unable to verify`. | Added **`Records match — pack not authenticated`** as Outcome #2 (`PO-DEC-01`) with distinct non-`Verified` visual styling and permanent copied-identifier warning; reserved `Unable to verify` strictly for missing, unavailable, stale, or ambiguous evidence. |
| **`CRIT-02`:** Positive `Verified` hero card shown simultaneously beneath an active `Safety alert (DO NOT USE)` card. | Active `Safety alert` suppresses positive hero badges (`Verified` and `Records match`) while preserving underlying registration/authentication findings inside *"What we checked"* (`PO-DEC-02`). |
| **`CRIT-03`:** Wave 1 assumed equal NAFDAC readiness across `medicine`, `herbal`, `device`, `food`, `beverage`, and `sachet water` with `0` eligible DB rows. | Narrowed initial pilot strictly to `medicine`, `food`, and bottled/canned `beverage` (`PO-DEC-03`), held `herbal`, `device`, and `sachet water` outside pilot, documented Greenbook vs. NAPAMS asymmetries, and mandated 150–250 two-person human-audited seed records (`PO-DEC-07`). |
| **`CRIT-04`:** Six redundant/premature Phase D tables, ER-diagram-vs-prose mismatch, and missed `ShareRecord.verdict` legacy enum constraint. | Rejected `AlertAffectedTarget` & `VerificationEvidenceSnapshot`; deferred `CanonicalProduct`, `ProductIdentifier`, `IngestionSyncRun`, & `AlertIngestionStaging`; documented additive extensions to `RegistryRecord`, `Alert`, `ShareRecord`, and `enum Verdict` / `enum RegistryStatus` (`PO-DEC-04`). |
| **`CRIT-05`:** Uncalibrated AI/regex category guesses (`\bml\b` -> `medicine`) silently deciding regulatory applicability. | Enforced 4-tier deterministic category precedence (`PO-DEC-05`), banned `ml` as a medicine trigger, required user confirmation on ambiguous categories, and added an inline category switcher on `/result`. |
| **`IMP-03` & `IMP-04`:** Assumed GS1 Nigeria API entitlement and cited unverified secondary SON/NCC USSD shortcodes (`*281*`, `*315#`). | Classified GS1 API as `3. Requires permission or commercial agreement` (`PO-DEC-08` `pending`, zero assumed entitlement), removed unverified USSD strings, and classified SON/NCC consumer channels as `4. Research and validation required`. |

---

## 5. Existing Technical Constraints Discovered in Codebase (Read-Only Audit)

1. **`ongoing_renewal` Absent From Prisma Enum:** `src/domain/types.ts:48` includes `'ongoing_renewal'`, whereas `prisma/schema.prisma:25–29` (`enum RegistryStatus`) only contains `active | inactive | unknown` (`src/lib/db/repository.ts:56–62` currently derives it from `fieldProvenance.portalStatus`).
2. **Non-Nullable Legacy `ShareRecord.verdict` Enum:** `prisma/schema.prisma:55–60, 209` constrains `ShareRecord.verdict` to `alert | number_problem | could_not_confirm | registered_matches`, requiring additive enum extension before `share-store.ts` moves off its in-memory `Map`.
3. **Volatile Serverless `Map` Stores:** `src/lib/server/scan-store.ts:38` and `src/lib/server/share-store.ts:36` store 30-minute scans and 30-day share records in Node process memory, losing state across Vercel cold starts (`PO-DEC-09`).
4. **Zero Production-Eligible Seed Rows & Raw String Lookup:** `prisma/seed.ts` sets `isProductionEligible: false` on all seeded records, and `src/lib/db/repository.ts:349` queries raw `registrationNumber` via case-insensitive `equals` rather than an indexed `normalizedRegistrationNumber`.
5. **Regex `\bml\b` Misclassification Bug:** `src/lib/ocr/pack-parser.ts:96` matches `\bml\b` to set `category = 'medicine'`, misclassifying bottled beverages and water when heuristic text parsing runs.
6. **Orchestrator Bypass Routes, Hardcoded Report Links & Missing Cron Routes:** `GET /api/lookup` and `PATCH /api/scans/[id]/confirm` bypass `VerificationOrchestrator`, `src/app/report/page.tsx:116–129` hardcodes `nafdac@nafdac.gov.ng` and `primus.nafdac.gov.ng`, `src/data/officialSources.ts:45–55` routes `herbal`/`device` to `napams` instead of `greenbook` (`UM-02`), `src/lib/server/scan-store.ts:27` retains `rawTextExcerpt` (`TD-05`), `prisma/schema.prisma:179` enforces global `@unique` on `Alert.alertNumber` (`TD-04`), and `src/app/api/` has zero scheduled retention cleanup endpoints.

---

## 6. Source Readiness Limitations (`Safeguard B`)

- **Live NAFDAC APIs / Automated Syncs (`3. Requires permission or commercial agreement`):** **Unavailable.** `NAFDAC_LIVE_LOOKUP = false` remains strictly enforced (`DR-001`). Even across the three pilot categories, Greenbook (`medicine`) offers name + NRN consumer handoff while NAPAMS (`food`, `beverage`) offers NRN-only consumer handoff.
- **GS1 Nigeria `Verified by GS1` & `Scan2Verify` (`3. Requires permission or commercial agreement`):** **Unavailable.** Documented strictly as a `pending` future enquiry (`PO-DEC-08`); only local Modulo-10 GTIN and GS1 AI syntax parsing (`1. Implemented and usable`) runs today.
- **SON `MANCAP`/`PAM` & NCC `Type Approval` (`4. Research and validation required` / `3. Requires permission`):** **Unavailable.** Excluded from consumer UI until post-pilot manual validation and terms review.
- **NAFDAC `alerts` and `mas` Landing URLs in `officialSources.ts` (`4. Research and validation required`):** Currently marked `"UNVERIFIED"` (`src/data/officialSources.ts:107, 119`) and automatically hidden until owner browser verification sets `lastVerifiedOn`.

---

## 7. Governance Classification: Pending, Technical-Validation & Policy-Approval Items (Not Treated as Approved)

Full four-bucket classification is maintained in [`OPEN_DECISIONS_AND_RISKS.md`](./OPEN_DECISIONS_AND_RISKS.md) §1.1 and [`PHASE_B21_FINAL_REVIEW.md`](./PHASE_B21_FINAL_REVIEW.md) §7:

1. **Decisions Approved in Principle:** `PO-DEC-01`, `PO-DEC-02`, `PO-DEC-03`, `PO-DEC-05`, `PO-DEC-07`, `PO-DEC-09`, `PO-DEC-10` *(long-term vision)*, plus `PO-DEC-04` *(subject to technical validation)*.
2. **Product Decisions Still Pending Explicit PO Resolution:**
   - **`PO-DEC-06` (`Status: pending` — Required Before Phase D.2):** Confirm whether matching a product name against a **batch-specific** recall when the user's pack batch was omitted/unreadable should render **`Recall check — enter batch number`** rather than a full `Safety alert` hero override (unless `isProductWideRecall == true`).
   - **`PO-DEC-08` (`Status: pending` — Required Before Any External GS1 Contact):** Separate Product Owner authorization before sending even a non-binding membership/API enquiry to `enquiries@gs1ng.org` (zero assumed API entitlement, zero authorized spend).
   - **`UM-02` (`Status: pending` — Before Wave 1B):** Parent UX grouping and Greenbook-vs-NAPAMS routing for `herbal` and `device`.
3. **Technical Decisions Requiring Validation:**
   - **`TD-01` (`Gate D1-Exit`):** `ShareRecord.verdict` + `safetyAlertState` two-column mapping (`DB-AMB-01`..`03`) & Neon Preview `DIRECT_URL` dry-run migration approval (`PO-DEC-04`).
   - **`TD-02` (`Pre-Wave 3`):** Defer `electronics` `enum Category` addition out of Phase D.1; validate `enum Category` + `subCategory String?` vs. `CategoryProfile` table before Wave 3.
   - **`TD-03` (`Gate D1-Exit`):** Keep Phase D.1 `RegistryStatus` addition strictly to confirmed `ongoing_renewal` (`DB-AMB-04`).
   - **`TD-04` (`Pre-Wave 3`):** Authority-scoped `[authority, alertNumber]` uniqueness on `Alert`.
   - **`TD-05` (`Phase D.2`):** Strip `rawTextExcerpt` before Redis `scan-store` writes and add authenticated `/api/cron` daily purge job.
4. **Policy & Legal Decisions Requiring Separate Approval:**
   - **`POL-01` (`PRD Gate G-07`):** Legal/privacy sign-off on the **proposed `90-day` operational window** for `VerificationAudit` / analytics (`PRD.md` §15.4) and final privacy notice disclosure for the `30m` scan and `30d` share product defaults.
   - **`POL-02`:** Written regulatory/commercial permissions (`EP-01`..`06`).
   - **`POL-03`:** Accountable two-person seed reviewer roster (`PO-DEC-07`) and native-speaker Nigerian Pidgin sign-off (`RG-05`).
   - **`POL-04` (`Status: deferred`):** Wave 3 plate font (`OD-03`) and Phase F brand-withdrawal human co-sign SOP (`OD-06`).

---

## 8. Deferred Implementation Work

Because Phase B.2 is strictly documentation-only, **100% of engineering, data curation, and schema execution remains deferred** to post-approval phases:
- **Track C.1 & C.2:** Manual owner NAPAMS `beverage` prefix check, `officialSources.ts` URL date verification, and two-person curation of the 150–250 pilot seed records.
- **Phase D.1 & D.2:** Additive Prisma migration, Upstash Redis `scan-store`, Neon `ShareRecord` persistence, `\bml\b` parser fix, 4-tier category classifier, 8-state provider normalization, orchestrator route consolidation, and 4-outcome + safety-override engine code.
- **Phase E.1a & G.1:** Result UI updates, bilingual `en`/`pcm` copy updates + native Pidgin review, and Nigerian retail shelf & 3G/4G latency benchmarking.
- **Waves 1B–4 & Phase F:** `water`/sachet water, `herbal`, `device`, `cosmetic`/`toothpaste`, `household`, `electronics`, `other`, and TrueLabel Business.

---

## 9. Risks Requiring Further Review

1. **Consumer Comprehension Between `Verified` and `Records match — pack not authenticated`:** Must be empirically tested in `Phase G.1` (`>= 80%` comprehension threshold) so visual badges and wording clearly communicate that documentary matches cannot detect copied numbers on refilled or counterfeit packs.
2. **Legacy Beverage NRN Prefix Coverage on NAPAMS:** While packaged food (`A1-7128`) was empirically verified on NAPAMS on 15 Dec 2026, older `01-xxxx` / `08-xxxx` beverage numbers must be spot-checked manually in Track C.1 before pilot launch.
3. **Human Seed Maintenance Throughput (`90-day` Freshness Decay):** Sustaining 150–250 two-person audited records requires a disciplined quarterly re-verification cadence (`Track C.2`) so records do not expire into `stale_data` simultaneously 90 days post-launch.
4. **Unvalidated Mobile Network Latency:** The `< 500 ms` local verification and `< 6.0 s` OCR p95 targets remain unvalidated engineering goals until tested over real Nigerian mobile networks on mid-range Android hardware (`Safeguard F`).

---

## 10. Document Consistency Matrix (All 13 Reconciled Specifications)

| Document | 4-Outcome Model (`PO-DEC-01`) | Recall Hero Override (`PO-DEC-02`) | Narrowed Pilot (`medicine`/`food`/`beverage`, `PO-DEC-03`) | Category Specific Rules (`PO-DEC-05`, `Safeguard D`) | 5-Level Source Readiness & 8-State Outcomes (`Safeguards A & B`) | Additive Schema & Redis/Neon Persistence (`PO-DEC-04`, `09`) | Decision Status Fidelity (`pending`/`deferred` Honoured) |
|---|---|---|---|---|---|---|---|
| `01. README.md` | Aligned | Aligned | Aligned | Aligned | Aligned | Aligned | Aligned |
| `02. PRODUCT_STRATEGY.md` | Aligned (§6) | Aligned (§6) | Aligned (§5.1–5.2) | Aligned (§6) | Aligned (§8) | N/A (Cross-ref) | Aligned |
| `03. PRODUCT_REQUIREMENTS.md` | Aligned (`FR-VERIFY-04`) | Aligned (`FR-VERIFY-04`, `US-05`) | Aligned (`US-01`..`03`) | Aligned (`FR-CLASS-01`..`03`, `FR-VERIFY-02`) | Aligned (`FR-VERIFY-05`, `Safeguard F`) | Aligned (`FR-SHARE-02`, `NFR-AVAIL-01`) | Aligned |
| `04. CATEGORY_VERIFICATION_MATRIX.md` | Aligned (§1.1) | Aligned (§1.1) | Aligned (§1.1, §4 Wave 1A) | Aligned (§1.1, §2) | Aligned (§3 Readiness `1–5`) | N/A (Cross-ref) | Aligned (`PO-DEC-08` pending) |
| `05. EVIDENCE_TAXONOMY.md` | Aligned (§1, §4) | Aligned (§1, §3 Family E, §4) | Aligned | Aligned | Aligned (§3 Family B & E) | Aligned (`EvidenceItem`) | Aligned (`OD-06` co-sign) |
| `06. DATA_SOURCE_STRATEGY.md` | Aligned | Aligned (§5.1) | Aligned (§1.1, §6) | Aligned (§2.4–2.5) | Aligned (§1.1 Readiness `1–5`) | Aligned | Aligned (`PO-DEC-08` pending) |
| `07. VERIFICATION_DECISION_MODEL.md` | Aligned (§2, §3.1–3.6, §4) | Aligned (§2, §3.5, §4) | Aligned (§4 Tables 4.1–4.2) | Aligned (§1, §4.3) | Aligned (§1.1 8-State Table) | Aligned (§3.6 `Verdict` enum) | Aligned (`PO-DEC-06` pending) |
| `08. SYSTEM_ARCHITECTURE.md` | Aligned (§2, §3) | Aligned (§2, §3) | Aligned (§4 `isInInitialPilot`) | Aligned (§3 Layer 3, §4) | Aligned (§3 Layer 4, `Safeguard F`) | Aligned (§1.2, §2) | Aligned |
| `09. EVIDENCE_DATA_MODEL.md` | Aligned (§3.2) | Aligned (§3.2) | Aligned (§3.3 150–250 seed) | Aligned (§3.2) | Aligned (§2 `EvidenceMatchOutcome`) | Aligned (§3.1–3.2, §4) | Aligned (`PO-DEC-04` validation gate) |
| `10. CONSUMER_EXPERIENCE.md` | Aligned (§3 Block 3) | Aligned (§3 Block 2) | Aligned (§3 Block 3) | Aligned (§2.5, §3 Block 4) | Aligned (§3 Block 6, §4) | Aligned (§3 Block 8, §5.1) | Aligned |
| `11. BUSINESS_PLATFORM_STRATEGY.md` | Aligned (§1, §2, §4) | Aligned (§4 Rule 4) | Aligned (§2) | Aligned | Aligned (`5. Planned`) | Aligned (Phase F deferred) | Aligned (§3.4 co-sign deferred) |
| `12. ENGINEERING_ROADMAP.md` | Aligned (Phase D.2, E.1a) | Aligned (Phase D.2, E.1a) | Aligned (§2, Track C.2, G.1) | Aligned (Phase D.2, E.3) | Aligned (Track C.1, Phase G.1) | Aligned (Phase D.1, D.2) | Aligned (Gates `B`..`G1`) |
| `13. OPEN_DECISIONS_AND_RISKS.md` | Aligned (`PO-DEC-01`) | Aligned (`PO-DEC-02`) | Aligned (`PO-DEC-03`) | Aligned (`PO-DEC-05`) | Aligned (`PO-DEC-08`, §2) | Aligned (`PO-DEC-04`, `09`) | Aligned (`PO-DEC-01`..`10`) |

---

## 11. Final Readiness Recommendation

**READY FOR PRODUCT OWNER APPROVAL (`Gate B-Exit`).**

Upon Product Owner sign-off on this reconciled package (and confirmation of pending item `PO-DEC-06`), engineering can safely proceed into Track C.1/C.2 and Phase D.1 without architectural ambiguity or scope contradictions.
