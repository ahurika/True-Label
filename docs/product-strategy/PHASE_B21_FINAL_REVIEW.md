# TrueLabel Phase B.2.1 — Final Consistency and Safety Review

> **Role:** Independent Staff Product Architect & Technical Documentation Reviewer  
> **Date:** 16 December 2026  
> **Branch:** `feat/consumer-verification-overhaul` (HEAD `b4e22e8` + preserved Phase A / A.2 working tree)  
> **Scope:** Documentation-only final consistency, safety-availability, retention-policy, category-taxonomy, and database-compatibility review across `docs/product-strategy/`  
> **Historical Baselines Preserved Untouched:** [`PHASE_B1_CONSISTENCY_REVIEW.md`](./PHASE_B1_CONSISTENCY_REVIEW.md) · [`docs/research/NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md`](../research/NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md)

---

## 1. Executive Summary

An independent line-by-line review of all **13 Phase B strategy documents**, [`PHASE_B1_CONSISTENCY_REVIEW.md`](./PHASE_B1_CONSISTENCY_REVIEW.md), [`PHASE_B2_RECONCILIATION_REPORT.md`](./PHASE_B2_RECONCILIATION_REPORT.md), [`docs/PRD.md`](../PRD.md), [`docs/product-governance/DECISION_REGISTER.md`](../product-governance/DECISION_REGISTER.md), [`prisma/schema.prisma`](../../prisma/schema.prisma), and `src/domain/*` / `src/lib/*` (read-only) uncovered **five semantic and architectural inconsistencies** that remained after Phase B.2:

1. **Safety Source Unavailability Falsely Downgrading Item Authentication (`VERIFICATION_DECISION_MODEL.md` & `EVIDENCE_TAXONOMY.md`):** Phase B.2 placed `"D5 Source Reachable?"` inside the `Verified` gate (`GateVer`), which caused an item-authenticated product (`D4 == item_authenticated`) encountering an unreachable safety index to fall through to **`Records match — pack not authenticated`**—making the factually false claim that the physical pack was *not authenticated*, while `CONSUMER_EXPERIENCE.md` lacked an explicit top-level UI state for `Safety check unavailable`, and 12 occurrences of `"fail-closed"` lacked explicit system and user-facing definitions.
2. **Unqualified Retention Policy Framing (`EVIDENCE_DATA_MODEL.md` & `PRODUCT_REQUIREMENTS.md`):** The `90-day` `VerificationAudit` retention period was presented alongside the `30-minute` Redis scan TTL and `30-day` `ShareRecord` TTL without noting that `docs/PRD.md` §15.4 explicitly marks the `90-day` window as *"Proposed 90-day operational window, subject to legal review"* (Gate `G-07`), that `src/lib/server/scan-store.ts:27` currently retains `rawTextExcerpt`, or that zero `/api/cron/*` cleanup routes exist in `src/app/api/` today.
3. **Implicit Category Mappings & Codebase Register Conflict (`CATEGORY_VERIFICATION_MATRIX.md` vs. `src/data/officialSources.ts`):** The mapping between the **8 long-term parent categories**, **11 granular category codes**, and **3 pilot categories** had not been consolidated into one canonical table, leaving unflagged structural nuances—most notably that `src/data/officialSources.ts:45–55` currently routes `herbal` and `device` to `napams` (`NON_DRUG_CATEGORIES`) rather than `greenbook` (`UM-02`), and legacy `PRD.md` overloaded `other` for *"Unknown categories"* (`UM-05`).
4. **Premature Irreversible `electronics` Enum Mutation & Unflagged DB Enum Ambiguities (`EVIDENCE_DATA_MODEL.md` & `ENGINEERING_ROADMAP.md`):** Phase B.2 scheduled adding `electronics` to PostgreSQL `enum Category` during **Phase D.1 (pre-pilot)**—even though all three pilot categories (`medicine`, `food`, `beverage`) already exist in `enum Category`, PostgreSQL cannot drop enum values once added, and `electronics` spans distinct `NCC` vs. `SON` sub-regimes (`TD-02`). Read-only schema review also surfaced four legacy-to-new mapping ambiguities (`DB-AMB-01`..`04`) and global `@unique` collision risk on `Alert.alertNumber` (`TD-04`).
5. **Decision Register Governance Bucketing (`OPEN_DECISIONS_AND_RISKS.md` & `PHASE_B2_RECONCILIATION_REPORT.md`):** Decisions needed explicit separation across **Approved in Principle**, **Still Pending**, **Technical Decisions Requiring Validation**, and **Policy Decisions Requiring Separate Approval** while strictly preserving `PO-DEC-06` and `PO-DEC-08` as `pending`.

All five areas have been resolved across the affected strategy documents without modifying any application code, Prisma schema, migrations, seeds, dependencies, environment variables, or Git history.

---

## 2. Corrections Made (By Document and Section)

1. **[`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md):**
   - *§1 & §1.1:* Defined the exact system and user-facing meaning of **`fail-closed`** across TrueLabel and updated the 8-state provider table so `D5` `source_unavailable` / `access_denied` remains an independent safety-plane state.
   - *§2 (Mermaid Flowchart) & §3.1:* Removed `D5 Source Reachable?` from `GateVer` so an unavailable safety source never mislabels an item-authenticated pack as *"Records match — pack not authenticated"*, and added the three explicit `D5` availability branches.
   - *§3.5 (`§3.5.A` & `§3.5.B`):* Added the **Three Mandatory Safety Availability States** table alongside the 7 alert-matching criteria.
   - *§3.6:* Expanded the **Legacy `Verdict` Enum Compatibility Table** across all three codebase status layers (`prisma/schema.prisma`, `src/domain/types.ts`, `src/domain/verification/types.ts`) and flagged `DB-AMB-01`..`03`.
2. **[`EVIDENCE_TAXONOMY.md`](./EVIDENCE_TAXONOMY.md):**
   - *§1, §3 (Family E) & §4:* Distinguished the three safety availability states, removed the rule blocking/downgrading `D1–D4` `Verified` on `D5` unavailability, and defined exact `fail-closed` safety behavior.
3. **[`DATA_SOURCE_STRATEGY.md`](./DATA_SOURCE_STRATEGY.md):**
   - *§5.1 (Item 10):* Aligned Neon `Alert` outage fallback with the independent 3-state safety plane (noting that a full Neon outage independently causes local `D1` `RegistryRecord` to return `source_unavailable` -> `Unable to verify` + `Safety check unavailable`).
4. **[`CONSUMER_EXPERIENCE.md`](./CONSUMER_EXPERIENCE.md):**
   - *§3 (Blocks 2 & 6):* Added explicit **`Safety check unavailable`** banner behavior in Block 2 (non-alarmist caution styling, zero invented recalls, zero `DO NOT USE`, zero *"no recall exists"*, preserving Block 3 primary findings) and three-state safety wording in Block 6 (*"What we checked"*).
5. **[`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md):**
   - *§1.1 (New) & §1.2:* Added the **Canonical Category Taxonomy** mapping all **8 long-term parent categories**, **11 granular category codes**, and **3 initial pilot categories** across regulatory classification, verification profile, pilot eligibility, and current source readiness, explicitly flagging unresolved mappings **`UM-01` through `UM-05`**.
6. **[`EVIDENCE_DATA_MODEL.md`](./EVIDENCE_DATA_MODEL.md):**
   - *§1.2 & §3.2:* Added the full read-only review of Prisma `Verdict`, `RegistryStatus`, `Category`, `ShareRecord.verdict`, `RegistrySource`, `RegistryRecord`, and `Alert` (`@unique alertNumber` `TD-04`), documented `DB-AMB-01`..`04`, and deferred `electronics` `enum Category` modification out of Phase D.1 to Wave 3 (`TD-02`).
   - *§4 (`§4.1` & `§4.2`):* Replaced the brief storage table with a full **7-Dimension Retention Policy Assessment** covering `30-minute` Redis scan TTL, `30-day` `ShareRecord` retention, and `90-day` `VerificationAudit` retention (`POL-01` pending policy approval), plus `rawTextExcerpt` scrubbing (`TD-05`), missing `/api/cron` routes, and Neon PITR implications.
   - *§5 (Rule 3):* Removed a stale residual mention of `ProductIdentifier` dual-reads left over from Phase B.
7. **[`PRODUCT_REQUIREMENTS.md`](./PRODUCT_REQUIREMENTS.md):**
   - *§1.3 (`FR-CLASS-01`), §1.4 (`FR-VERIFY-04`), §2 (`NFR-AVAIL-01`, `NFR-PRIV-01`), & §4:* Aligned taxonomy references (`UM-05`), 3-state safety plane rules, explicit outage behavior (replacing bare `Fail-Closed`), and retention governance status (`POL-01`).
8. **[`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md):**
   - *§2, §3 (Layers 11–12), §4 (`IUnifiedEvidenceProvider` & Sequence Diagram), & §5 (Control 11):* Unified `GranularProductCategory` typing, added `Records match` and 3-state safety status to the sequence diagram, noted `POL-01` on `90d` audit storage, and specified exact system/UX behavior for every `fail-closed` reference.
9. **[`PRODUCT_STRATEGY.md`](./PRODUCT_STRATEGY.md) & [`README.md`](./README.md):**
   - Aligned Principle 5 (3-state safety behavior), §5 taxonomy link, and reading order entry `15`.
10. **[`ENGINEERING_ROADMAP.md`](./ENGINEERING_ROADMAP.md), [`OPEN_DECISIONS_AND_RISKS.md`](./OPEN_DECISIONS_AND_RISKS.md) & [`PHASE_B2_RECONCILIATION_REPORT.md`](./PHASE_B2_RECONCILIATION_REPORT.md):**
    - Deferred `electronics` enum DDL from Phase D.1 to Wave 3 (`TD-02`), added `TD-05` (`rawTextExcerpt` & `/api/cron` purge job) to Phase D.2, and organized all governance items into the four mandatory decision classes while keeping `PO-DEC-06` and `PO-DEC-08` strictly `pending`.

---

## 3. Canonical Category Taxonomy

The authoritative mapping between the **8 long-term parent categories**, **11 granular category codes** (`10` existing in `prisma/schema.prisma:42–53` & `src/domain/types.ts:8–18` + `1` planned Wave 3 `electronics` code), and **3 narrowed initial pilot categories** (`PO-DEC-03`) is established in [`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md) §1.1:

| Long-Term Parent Category (8) | Granular Code (11) | Code Status Today | Regulatory Classification | Verification Profile | Pilot Eligibility (`PO-DEC-03`) | Current Source Readiness (`Safeguard B`) |
|---|---|---|---|---|---|---|
| **1. Food** | `food` | Exists in DB & domain | Mandatory NAFDAC food registration (`NAPAMS`); optional SON `MANCAP`; FCCPC recalls | `PROFILE_FOOD_PACKAGED` | **IN INITIAL PILOT** *(packaged foods)* | `1. Implemented` (local logic; `0` prod rows) + `2. External handoff` (`NAPAMS` verified `2026-12-15`) |
| **2. Beverages** | `beverage` | Exists in DB & domain | Mandatory NAFDAC beverage registration (`NAPAMS`); optional SON `MANCAP` | `PROFILE_BEVERAGE_PACKAGED` | **IN INITIAL PILOT** *(bottled & canned only — `UM-01`)* | `1. Implemented` (`0` prod rows) + `2. External handoff` (`NAPAMS` marked `true`; Track C.1 legacy prefix check) |
| **3. Packaged Water** | `water` | Exists in DB & domain | Mandatory NAFDAC table/sachet water licensing (`NAPAMS`, 5-year renewal) | `PROFILE_WATER_BOTTLED` / `PROFILE_WATER_SACHET` (`UM-01`) | **HELD OUTSIDE PILOT** *(sachet explicitly excluded; bottled Wave 1B)* | `1. Implemented` + `2. External handoff` + `4. Research required` (LDPE sachet OCR & `C1-` prefixes) |
| **4. Medicines** | `medicine` | Exists in DB & domain | Mandatory NAFDAC drug registration (`Greenbook`); unit-exact clinical strength; label-only; optional MAS PIN | `PROFILE_MEDICINE_PHARMA` | **IN INITIAL PILOT** *(human pharmaceuticals only)* | `1. Implemented` (OCR, unit strength, `ongoing_renewal`, MAS SMS guide; `0` prod rows) + `2. External handoff` (`Greenbook` verified `2026-12-15`) |
| **4. Medicines** *(provisional — `UM-02`)* | `herbal` | Exists in DB & domain | NAFDAC Herbal / Nutraceutical regulation (`A7-xxxx` / `L` listing caveat; multi-herb composition) | `PROFILE_HERBAL_PENDING` | **HELD OUTSIDE PILOT** | `4. Research and validation required` (Greenbook vs. NAPAMS conflict in `officialSources.ts:52`) |
| **4. Medicines** *(provisional — `UM-02`)* | `device` | Exists in DB & domain | NAFDAC Medical Device regulation (model/sterility checks without drug `strength`) | `PROFILE_DEVICE_PENDING` | **HELD OUTSIDE PILOT** | `4. Research and validation required` (parent UX label & Greenbook vs. NAPAMS conflict in `officialSources.ts:51`) |
| **5. Beauty & Personal Care** | `cosmetic` | Exists in DB & domain | Mandatory NAFDAC cosmetics registration (`02-`/`A2-`); prohibited-substance alerts | `PROFILE_PERSONAL_CARE` | **Post-Pilot (Wave 2)** | `4. Research and validation required` (`registerCoverageConfirmed: false`, `RG-01`) |
| **5. Beauty & Personal Care** | `toothpaste` | Exists in DB & domain | Mandatory NAFDAC oral-care registration (kept distinct from `cosmetic` per `PRD.md` §3.2) | `PROFILE_ORAL_CARE` | **Post-Pilot (Wave 2)** | `4. Research and validation required` (`registerCoverageConfirmed: false`, `RG-01`) |
| **6. Electronics & Electrical** | `electronics` | **Planned (Wave 3)** — *not in DB/domain (`TD-02`)* | **NAFDAC `Not applicable`.** **NCC Type Approval** (radio/telecom only) + **SON** (`MANCAP`/`SONCAP`/`PAM`) + **FCCPC** | `PROFILE_ELECTRONICS_TELECOM` / `PROFILE_ELECTRICAL_PASSIVE` (`UM-03`) | **Post-Pilot (Wave 3)** | `5. Planned` + `4. Research required` (`RG-03`) + `3. Requires permission` (SON/GS1 APIs) |
| **7. Household Products** | `household` | Exists in DB & domain | **Split (`UM-04`):** NAFDAC mandatory for chemical biocides/pesticides; SON `MANCAP` / general retail for cleaners/wares | `PROFILE_HOUSEHOLD_BIOCIDE` / `PROFILE_HOUSEHOLD_GENERAL` | **Post-Pilot (Waves 2–3)** | `1. Implemented` (OCR + alerts only; positive reg blocked today) + `4. Research required` (biocide split) |
| **8. Other Packaged Goods** | `other` | Exists in DB & domain | General **FCCPC** safety + optional **SON** NIS + GS1/brand identity (no universal NAFDAC mandate) | `PROFILE_GENERAL_MERCHANDISE` *(distinct from `unknown` — `UM-05`)* | **Post-Pilot (Wave 4)** | `1. Implemented` (OCR + local GTIN syntax) + `3. Requires permission` (`PO-DEC-08`) + `5. Planned` (Business) |

### Flagged Unresolved Category Mappings (Not Invented)
- **`UM-01` (`water` and `beverage` packaging subtypes):** `water` merges bottled and sachet water in one DB enum value, and `beverage` has no packaging-format column; Wave 1A/1B rules must distinguish bottled/canned vs. sachet without premature enum splits.
- **`UM-02` (`herbal` and `device` parent grouping & `officialSources.ts` conflict — PENDING):** `src/data/officialSources.ts:45–55` currently places `herbal` and `device` in `NON_DRUG_CATEGORIES` (`napams`), whereas NAFDAC Greenbook lists herbals and medical devices, and consumer medical devices are not "medicines" in shopper language. Held outside pilot until Track C.1 and PO review resolve both routing and parent label.
- **`UM-03` (`electronics` telecom vs. passive electrical split):** Requires subtype differentiation (`NCC` applies only to radio/telecom equipment) and Wave 3 schema validation (`TD-02`).
- **`UM-04` (`household` biocide vs. general cleaner split):** Requires subtype classification before lifting `verdict-engine.ts`'s current blanket `household` block.
- **`UM-05` (`other` vs. `ambiguous/unclassified`):** Ambiguous scans must trigger `categoryConfirmationRequired` (`PO-DEC-05`) rather than falling silently into `other` (which would waive NAFDAC checks).

---

## 4. Safety Source Availability Behavior & Exact `Fail-Closed` Semantics

### 4.1 Three Explicit Safety Plane States (`D5`)

| State | System Condition | Effect on Hero & Primary Outcome (`D1–D4`) | Mandatory User-Facing Behavior |
|---|---|---|---|
| **1. Confirmed active matching safety alert** (`active_safety_alert`) | Reachable safety source returns an active (`alertStatus == 'active'`), provenance-verified alert matching exact batch/serial OR explicit product-wide scope (`isProductWideRecall == true`). | **Suppresses positive primary hero badges** (`Verified` and `Records match — pack not authenticated`) (`PO-DEC-02`). Renders **`Safety alert`** as top hero; preserves underlying `D1–D4` findings in *"What we checked"*. | Displays authority, alert number, matched batch/product, severity, and recall instructions. |
| **2. Successfully checked source with no applicable alert found** (`no_matching_alert_in_checked_index`) | Safety source query succeeded (`available` / `cached`) with zero matching active product/batch alerts *(brand-only matches render an informational `Brand safety advisory` chip, never `DO NOT USE`)*. | Primary `D1–D4` outcome renders normally as hero (`Verified`, `Records match — pack not authenticated`, `Discrepancy detected`, or `Unable to verify`). | *"What we checked"* records: *"Checked against [Source] (last updated [date]) — no matching safety alert found"* (plus stale-index disclosure if `lastCheckedAt > 14 days`; never claims physical safety). |
| **3. Safety source unavailable or inconclusive** (`safety_source_unavailable` / `safety_check_inconclusive`) | Safety source timed out / failed (`source_unavailable`, `access_denied`), OR product matched a batch-scoped recall while pack batch was omitted/unreadable (`batch_check_required`, pending `PO-DEC-06`). | **Remains an independent orthogonal evidence state.** Preserves the underlying `D1–D4` primary verification outcome truthfully (never mislabelling an authenticated item as *"pack not authenticated"*, and never inventing a `Discrepancy detected`). *(Note: if a full Neon outage caused both `D1` and `D5` to fail, `D1` independently resolves the primary outcome to `Unable to verify`.)* | • **Does NOT** invent an active recall.<br>• **Does NOT** display unsupported `DO NOT USE`.<br>• **Does NOT** claim that no active recall exists.<br>• Displays an explicit **`Safety check unavailable`** caution banner directly in Block 2 above the primary outcome card + in *"What we checked"*, with retry / verified official recall link actions. |

### 4.2 Standardized Definition of `Fail-Closed`
Across all 13 strategy documents, `fail-closed` is now explicitly defined at both layers:
- **System behavior:** On timeout, error, unparseable unit strength, or partial-coverage absence, **refuse** to advance unverified positive claims (`Verified`, `Records match`, *"no recall exists"*) **and refuse** to emit unsupported negative accusations (`Discrepancy detected`, `DO NOT USE`); emit the exact typed availability/ambiguity state (`source_unavailable`, `access_denied`, `stale_data`, `inconclusive_result`).
- **User-facing behavior:** State plainly which check could not be completed and why, preserve independently verified findings from other dimensions truthfully, and surface an immediate recovery path (retry, disambiguation prompt, or `OfficialCheckCard` handoff).

---

## 5. Retention Policy Assessment

None of TrueLabel's retention windows are represented as statutory durations fixed by Nigerian law. Full details are incorporated in [`EVIDENCE_DATA_MODEL.md`](./EVIDENCE_DATA_MODEL.md) §4.1:

| Retention Policy | Governance Status | Purpose & Data Stored | Security, Expiry, Deletion & Recovery Summary |
|---|---|---|---|
| **1. `30-Minute` Redis Scan-State TTL** (`tl:scan:{id}`) | **Approved internal product default** (`AGENTS.md` §9.3, `docs/PRD.md` §15.4 *"Maximum 30 minutes"*), subject to Gate `G-07` privacy notice review. | Bridges single-session OCR -> disambiguation/edit -> verify across Vercel instances. Stores CSPRNG `scanId`, pack text strings, confirmed inputs, result. **Zero images (`0s`), zero PINs, zero user PII.** *(Code audit gap `TD-05`: strip `rawTextExcerpt` in `scan-store.ts:27` before Redis write.)* | Native Redis `EX 1800` atomic eviction + explicit `DEL` on reset. Non-recoverable on eviction; client `sessionStorage` enables stateless `POST /api/verify` recovery in active tab. |
| **2. `30-Day` Share-Record Retention** (`ShareRecord` in Neon) | **Approved internal product default** (`AGENTS.md` §9.4, `docs/PRD.md` §15.4 *"30 days"*), subject to Gate `G-07` privacy notice review. | Read-only `/shares/[token]` receipts for family/pharmacist sharing. Stores `SHA-256(token)` (`192-bit` random token; **raw token never stored**), sanitized `confirmedInputs` (+ `OfficialCheckInput` per `DR-002`), outcomes, timestamps. **Zero images, zero PINs, zero sender PII.** | Dual enforcement: read-time `WHERE expiresAt > NOW()` filter + daily authenticated Vercel Cron hard `DELETE` *(cron endpoint must be built in Phase D.2; absent today)*. Permanently unrecoverable after delete (subject to Neon's 1–7d PITR WAL window). |
| **3. `90-Day` Audit Retention** (`VerificationAudit` / `Event` / `ExtractionLog` in Neon) | **Proposed operational default — PENDING policy & legal decision (`POL-01`, `docs/PRD.md` §15.4 *"Proposed 90-day operational window, subject to legal review"*, Gate `G-07`).** | Incident forensics, provider reliability monitoring, recall/discrepancy QA, provenance audit. Stores NRN/batch, boolean barcode/serial markers (`audit-repository.ts:44–45`), pack attributes, sources consulted, status strings. **Zero images, zero PINs, zero user-entered handoff free text (`DR-002`), zero raw phones/IPs.** | Write-only from online app (DB RBAC access only). Bounded batch hard `DELETE` via daily Vercel Cron once `POL-01` confirms duration *(no purge job exists today)*. Non-blocking write (`audit-repository.ts:72`); unrecoverable after purge + Neon PITR window. |

---

## 6. Database Compatibility Findings (Read-Only Review)

Inspection of [`prisma/schema.prisma`](../../prisma/schema.prisma), [`src/domain/types.ts`](../../src/domain/types.ts), and [`src/domain/verification/types.ts`](../../src/domain/verification/types.ts) established:

1. **`enum Verdict` (`schema.prisma:55–60`) & `ShareRecord.verdict` (`line 209`):**
   - Current DB literals: `alert | number_problem | could_not_confirm | registered_matches` (`ShareRecord.verdict` is **non-nullable**; `Event.verdict` at `line 261` is nullable).
   - **Exact Legacy Read → New Outcome Mappings:**
     - `registered_matches` → `Records match — pack not authenticated` (`documentary_match`) (**never** `Verified`, as zero live `Family D` APIs existed for historical rows — `DB-AMB-02`).
     - `number_problem` → `Discrepancy detected` (`discrepancy_detected`).
     - `could_not_confirm` → `Unable to verify` (`unable_to_verify`).
     - `alert` → Recomputes `D5 = active_safety_alert` **and** underlying `D1–D4` primary outcome deterministically from `ShareRecord.confirmedInputs`.
   - **Ambiguous Mappings Flagged for Explicit Phase D.1 Approval:**
     - **`DB-AMB-01` (`TD-01`):** Single-column `ShareRecord.verdict` cannot simultaneously hold an active `Safety alert` and an underlying `Verified` / `Records match` primary outcome. Proposed contract (requiring Phase D.1 approval): extend `enum Verdict` additively with `item_verified`, `documentary_match`, `discrepancy_detected`, `unable_to_verify` for the primary outcome and add `ShareRecord.safetyAlertState String?` for the 3-state safety plane.
     - **`DB-AMB-02`:** `item_verified` must be added before any `Family D` API goes live so authenticated checks never collide with `registered_matches`.
     - **`DB-AMB-03`:** Domain `service_unavailable` and `could_not_verify` both map to `Unable to verify`; `reasonCodes` must preserve `SOURCE_UNAVAILABLE` vs. `PARTIAL_COVERAGE_MISS`.
2. **`enum RegistryStatus` (`schema.prisma:25–29`) vs. Domain `RegistryStatus` (`src/domain/types.ts:48`):**
   - DB has `active | inactive | unknown`; domain adds `'ongoing_renewal'` (currently derived via `fieldProvenance.portalStatus` in `src/lib/db/repository.ts:56–62`).
   - **`DB-AMB-04` (`TD-03`):** Adding `ongoing_renewal` (empirically verified on Greenbook `B4-0953`) is confirmed necessary. Adding unconfirmed literals (`expired`, `suspended`, `revoked`) is held pending Phase D.1 review so existing computed expiry semantics (`status = 'active'` + past `registeredUntil`) do not diverge from stored status literals.
3. **Existing `RegistrySource`, `RegistryRecord`, and `Alert` Constraints:**
   - `RegistrySource` enforces `@@unique([name, category])` with non-nullable `category`; `RegistryRecord` enforces non-nullable `registrationNumber` and `@@unique([sourceId, category, registrationNumber])`—100% compatible with the 3-category NAFDAC initial pilot, while reusing `registrationNumber` for non-statutory Wave 3 GTIN/model identifiers requires Wave 3 validation.
   - **`TD-04` (`Alert.alertNumber` Global Uniqueness):** `Alert.alertNumber` (`schema.prisma:179`) is globally `@unique`; before non-NAFDAC authorities (`FCCPC`, `SON`, or Phase F brand recalls) are ingested, uniqueness must be scoped by `[authority, alertNumber]` or authority-prefixed.
4. **Should `electronics` Be Added to `enum Category`? (`TD-02`):**
   - **Assessment:** All three initial pilot categories (`medicine`, `food`, `beverage`) **already exist** in `enum Category`. Because PostgreSQL `ALTER TYPE` cannot drop or rename enum literals once committed, and `electronics` spans distinct `NCC` (radio/telecom) vs. `SON` (passive electrical) sub-regimes (`UM-03`), **`electronics` is deferred out of Phase D.1 (pre-pilot)** and scheduled for Wave 3 technical validation comparing Option A (`enum Category` + `subCategory String?`) vs. Option B (data-driven `CategoryProfile` reference table).

---

## 7. Decision Register Status (Four Governance Classes)

Full 9-attribute entries reside in [`OPEN_DECISIONS_AND_RISKS.md`](./OPEN_DECISIONS_AND_RISKS.md) §1–§1.1. **`PO-DEC-06` and `PO-DEC-08` remain strictly `pending`** (zero status changes were made silently):

| Governance Class | Items & Exact Status | Blocking Gate |
|---|---|---|
| **1. Decisions Approved in Principle** | `PO-DEC-01` (4-outcome primary model), `PO-DEC-02` (3-state safety plane & active recall hero suppression), `PO-DEC-03` (narrowed pilot: `medicine`, `food`, bottled/canned `beverage`), `PO-DEC-05` (4-tier deterministic category classification), `PO-DEC-07` (two-person human seed review), `PO-DEC-09` (Redis scan + Neon share persistence), `PO-DEC-10` *(long-term 8-category vision boundary)* | Ready for final PO `Gate B-Exit` sign-off |
| **2. Decisions Still Pending PO Resolution** | **`PO-DEC-06` (`pending`)**: Batch-omitted recall UX (`Recall check — enter batch number` vs. full `Safety alert` on batch-scoped recalls).<br>**`PO-DEC-08` (`pending`)**: Whether to authorize a non-binding exploratory GS1 Nigeria enquiry (`enquiries@gs1ng.org`; zero API entitlement or spend assumed).<br>**`UM-02` (`pending`)**: `herbal` & `device` parent UX grouping and Greenbook-vs-NAPAMS routing (`officialSources.ts:51–52`). | `PO-DEC-06` before Phase D.2; `PO-DEC-08` before any GS1 contact; `UM-02` before Wave 1B |
| **3. Technical Decisions Requiring Validation** | **`PO-DEC-04` & `TD-01`**: Additive `ShareRecord.verdict` + `safetyAlertState` contract & Neon Preview `DIRECT_URL` dry-run.<br>**`TD-02`**: `electronics` schema representation (`enum Category` + `subCategory` vs. `CategoryProfile` table, deferred to Wave 3).<br>**`TD-03`**: Minimal `ongoing_renewal` `RegistryStatus` addition.<br>**`TD-04`**: Authority-scoped `Alert.alertNumber` uniqueness before Wave 3.<br>**`TD-05`**: Strip `rawTextExcerpt` before Redis writes + build `/api/cron` daily purge job. | `TD-01`, `TD-03` at `Gate D1-Exit`; `TD-05` at `Gate D2-Exit`; `TD-02`, `TD-04` before Wave 3 |
| **4. Policy Decisions Requiring Separate Approval** | **`POL-01`**: Legal/NDPA review of the **proposed `90-day` operational window** for `VerificationAudit` / analytics (`PRD.md` Gate `G-07`) + final privacy notice sign-off on `30m`/`30d` defaults.<br>**`POL-02`**: Written regulatory/commercial agreements (`EP-01`..`06`).<br>**`POL-03`**: Accountable two-person reviewer roster (`PO-DEC-07`) & native Pidgin sign-off (`RG-05`).<br>**`POL-04` (`deferred`)**: Wave 3 plate font (`OD-03`) & Phase F brand-withdrawal co-sign SOP (`OD-06`). | `POL-01`, `POL-03` before `Gate G1-Pilot-Launch`; `POL-02` before enabling any external sync/API |

---

## 8. Independent Cross-Document Consistency Audit & Remaining Risks

### 8.1 Twelve-Point Consistency Verification Across All 13 Strategy Documents
1. **Four primary outcomes consistently defined:** Verified across all 13 documents (`Verified`, `Records match — pack not authenticated`, `Discrepancy detected`, `Unable to verify`).
2. **Safety alert behavior consistent across architecture, decision model, and UX:** Confirmed—`D5` evaluates 3 explicit availability states; active recalls suppress positive hero badges while preserving `D1–D4` in details; unavailable safety sources render `Safety check unavailable` without falsifying `D1–D4`, inventing recalls, or claiming *"no recall exists"*.
3. **Source unavailability never treated as a negative product finding:** Enforced across all 8 provider states (`Safeguard A`) and every `fail-closed` definition.
4. **Category taxonomy consistent:** Canonical 8-parent ↔ 11-granular ↔ 3-pilot taxonomy established in `CATEGORY_VERIFICATION_MATRIX.md` §1.1 with `UM-01`..`05` flagged transparently.
5. **Pilot scope consistent:** Restricted everywhere to `medicine`, `food`, and bottled/canned `beverage` (`150–250` human-audited records), excluding `herbal`, `device`, and `sachet water`, with zero comprehensive-market claims.
6. **Source readiness accurately represented:** 5-level `Safeguard B` labels applied uniformly; `NAFDAC_LIVE_LOOKUP = false` preserved.
7. **Seed governance consistent:** Two-person review (`Curator != Verifier`), 9 mandatory attributes, `90-day` freshness decay, and soft-retraction rules aligned across `EVIDENCE_DATA_MODEL.md`, `ENGINEERING_ROADMAP.md`, and `OPEN_DECISIONS_AND_RISKS.md`.
8. **Retention policies consistently described:** `30m` scan and `30d` share framed as internal product defaults; `90d` audit explicitly marked as a proposed operational default pending `POL-01` legal review.
9. **Legacy enum compatibility documented:** Exact bidirectional mappings and `DB-AMB-01`..`04` documented without touching `prisma/schema.prisma`.
10. **No unapproved external integration represented as available:** NAFDAC APIs/syncs, GS1 API (`PO-DEC-08`), SON/NCC channels, and MAS APIs remain marked unavailable/pending permission or research.
11. **No aspirational performance target represented as measured performance:** `< 500 ms` local verify and `< 6.0 s` OCR remain labelled unvalidated engineering targets (`Safeguard F`), separated from measured `103–137 KB` bundle output.
12. **Roadmap does not authorize implementation prematurely:** `Gate B-Exit` explicitly gates all Phase C/D work.

### 8.2 Remaining Risks & Unresolved Items (Not Concealed)
- **Zero unresolved cross-document contradictions remain** inside the 13 reconciled Phase B specification files.
- **Legacy repository documents outside `docs/product-strategy/`** (`AGENTS.md` and `docs/PRD.md`) intentionally remain untouched per strict Phase B scope rules and continue to describe earlier v3.1/v4.0 NAFDAC-only verdict names as documented in `README.md` §2 until Product Owner sign-off authorizes updating them.
- **Open operational & pending items requiring post-review action:** `PO-DEC-06` (`pending` batch-omitted recall prompt), `PO-DEC-08` (`pending` GS1 enquiry authorization), `POL-01` (`90-day` audit retention legal sign-off), `UM-02` (`herbal`/`device` `officialSources.ts` routing conflict before Wave 1B), `TD-01`..`05` (Phase D.1/D.2 schema & Redis scrubbing validations), and empirical `Phase G.1` Nigerian shopper comprehension and 3G/4G latency testing.

---

## 9. Validation Results

- **File Inventory:** All **13** Phase B strategy documents, [`PHASE_B1_CONSISTENCY_REVIEW.md`](./PHASE_B1_CONSISTENCY_REVIEW.md), [`PHASE_B2_RECONCILIATION_REPORT.md`](./PHASE_B2_RECONCILIATION_REPORT.md), and [`PHASE_B21_FINAL_REVIEW.md`](./PHASE_B21_FINAL_REVIEW.md) (**16** markdown files in `docs/product-strategy/`) verified present.
- **Historical File Integrity (SHA-256 Verified Unchanged):**
  - `docs/product-strategy/PHASE_B1_CONSISTENCY_REVIEW.md`: `B54629A5EE2DD23628B537E625487F8036D71A2F795DFF8BBA3C785403DFC21B`
  - `docs/research/NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md`: `CDA8F9929A3620564E483FF8131C069E77D0ABB7A5810F0B14A4FA896DC92655`
- **Cross-Reference & Terminology Audit:** `0` broken relative links across all 16 files; `0` bare/unspecified `"fail-closed"` occurrences; `0` stale three-outcome or unverified USSD strings.
- **Strict Scope & Git Safety Verification (`git diff --check` exit `0`, `git status --short` verified):** Zero modifications to `src/` (beyond the preserved pre-existing 21 modified + 3 untracked Phase A / A.2 working-tree files), `prisma/schema.prisma`, `prisma/migrations/`, `prisma/seed.ts`, `package.json`, `.env*`, Vercel config, Production services, or Git commit history.

---

## 10. Final Recommendation

**READY FOR FINAL PRODUCT OWNER APPROVAL.**
