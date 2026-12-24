# TrueLabel Phase B.1 — Product Owner Consistency & Feasibility Review

> **Review Mode:** Strictly Read-Only Product, Regulatory, Data-Model & Architectural Audit  
> **Date:** 16 December 2026  
> **Scope Audited:** All 13 documents under `docs/product-strategy/` cross-checked against `prisma/schema.prisma`, `src/domain/*`, `src/app/*`, `src/lib/*`, `src/data/officialSources.ts`, `docs/product-governance/DECISION_REGISTER.md`, and `docs/research/NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md`.  
> **Code & Strategy Preservation:** Zero application files, Prisma schemas, migrations, or existing Phase A / Phase B documents were modified.

---

## Executive Assessment

The Phase B documentation package establishes a sound multi-evidence, multi-category vision and preserves TrueLabel's core engineering stack and non-authentication safety laws. However, cross-examining the 13 documents against **actual repository state** and **Nigerian retail realities** reveals **5 Critical contradictions/flaws**, **8 Important gaps**, and **4 Deferred items** that must be adjudicated by the Product Owner before approving Phase B or writing Phase D/E code.

Most notably:
1. **Outcome UX Trap (`CRIT-01`):** Requiring live item-level serialization (`Family D`) for `Verified` while collapsing all documentary matches into the primary headline **`Unable to verify`** causes **100% of legitimate Nigerian products today**—even after a matching NAFDAC lookup or completed `OfficialCheckCard` handoff—to display `Unable to verify`, directly contradicting shipped `DR-002` (`Registered and matches`) and destroying everyday consumer utility.
2. **Dangerous Visual Coexistence (`CRIT-02`):** Allowing a primary **`Verified`** card to render immediately beneath an active **`Safety alert (DO NOT USE)`** banner creates contradictory user guidance on recalled authentic batches.
3. **Over-Broad Initial Wave & Zero-Seed Reality (`CRIT-03`):** Wave 1 bundles four NAFDAC categories (*Medicines [including herbals & devices], Food, Beverages, and Packaged/Sachet Water*) as if shared NAFDAC jurisdiction implies equal verification readiness, while `prisma/seed.ts` currently contains **zero** production-eligible records (`100%` local DB miss rate in production).
4. **Premature Schema Duplication & Missed Enum Blocker (`CRIT-04`):** `EVIDENCE_DATA_MODEL.md` proposes six new tables (`CanonicalProduct`, `ProductIdentifier`, `IngestionSyncRun`, `AlertIngestionStaging`, plus diagram-only `AlertAffectedTarget` and `VerificationEvidenceSnapshot`) that duplicate `RegistryRecord`, `ReferenceProduct`, and `VerificationAudit.matchingEvidence`, while missing that `ShareRecord.verdict` in `prisma/schema.prisma:209` is locked to the legacy 4-value `enum Verdict`.
5. **OCR Category Misclassification Risk (`CRIT-05`):** Treating automatic Vision/regex category inference as reliable (`pack-parser.ts:96` currently classifies any label containing `ml` as `medicine`, and defaults unknown text to `food`) risks routing unlabelled regulated goods into non-NAFDAC profiles (`electronics` / `other_packaged_goods`) where missing statutory numbers are silently excused.

---

## Severity Classification Key

- **`[CRITICAL]`** — Must be resolved by Product Owner decision and specification amendment **before Phase B approval (`Gate B-Exit`)**.
- **`[IMPORTANT]`** — Should be resolved **before or at the start of Phase C / Phase D** to prevent engineering rework or false verification outcomes.
- **`[DEFERRED]`** — Valid long-term concern that can safely wait until later engineering phases (Phase E.3, Phase F, or Phase G).

---

## 1. Critical Contradictions (`[CRITICAL]`)

### `CRIT-01` — Collapsing Valid Documentary Matches Into `Unable to verify` Breaks Consumer Utility and Contradicts `DR-002`
- **Where Found:** `VERIFICATION_DECISION_MODEL.md` (§2 lines 33–35; §3.1 lines 62–75; §3.3 line 109; Tables 4.1–4.3 lines 133, 145, 157) vs. `CONSUMER_EXPERIENCE.md` (§3 line 96) vs. `docs/product-governance/DECISION_REGISTER.md` (`DR-002` lines 20–35) and `docs/NAFDAC_HANDOFF_FIX.md` (line 48).
- **The Contradiction & Practical Flaw:**
  1. TrueLabel currently has **zero** live item-level authentication APIs (`Family D`) integrated in production: MAS vendors have no public APIs, SON PAM has no public API, GS1 `Scan2Verify` requires enterprise onboarding, and TrueLabel Business OEM enrolment is deferred to Phase F. Furthermore, >95% of Nigerian groceries, beverages, bottled/sachet water, cosmetics, and general OTC packs **do not carry unique item-level serial codes on the physical package**.
  2. Under `VERIFICATION_DECISION_MODEL.md` §3.1, every check without live `D4 == item_authenticated` resolves to primary outcome **`Unable to verify`** (`DOCUMENTARY_MATCH_UNAUTHENTICATED`).
  3. Even worse: when a local lookup misses (`Unable to verify`), the UI prompts the shopper to spend 60 seconds completing the 3-step `OfficialCheckCard` handoff on NAPAMS/Greenbook. When they find the official record, return to TrueLabel, and enter matching active product details, `VERIFICATION_DECISION_MODEL.md:67, 109` **still returns `Unable to verify`** (both because `D4` is absent and because `user_reported` is Rank 7)! That directly contradicts binding decision `DR-002` (which returns `Registered and matches` with user-entry attribution) and renders the handoff UX futile.
- **Recommended Resolution (See `PO-DEC-01`):**
  - Keep **`Verified`** (or **`Item authenticated`**) strictly reserved for authorised item-level authentication (`Family D`) + matched identity + valid regulatory standing—**never** weaken that rule.
  - Introduce a distinct 4th primary consumer outcome for documentary alignment—**`Records match` / `Registered and matches` (Physical pack not authenticated)**—separate from **`Unable to verify`**!
  - Reserve **`Unable to verify`** strictly for cases where TrueLabel *genuinely could not complete documentary or identity comparison* (partial DB miss awaiting handoff, NRN-only input without pack name, unreadable photo, unconfirmed category without records, or service outage).
  - Pair **`Records match`** permanently with the non-dismissible copied-identifier limitation banner (*"Registration and label details match available records. Because numbers and barcodes can be copied, this does not authenticate physical contents."*).

### `CRIT-02` — Conflicting Simultaneous Display of `Verified` and Active `Safety alert`
- **Where Found:** `VERIFICATION_DECISION_MODEL.md` (§3.1 line 71; Table 4.1 Row 6 line 137) vs. `CONSUMER_EXPERIENCE.md` (§3 Priority Table lines 95–96).
- **The Contradiction:**
  - `VERIFICATION_DECISION_MODEL.md` Table 4.1 line 137 outputs **Primary Outcome = `Verified`** alongside **Safety Banner = `Safety alert (DO NOT USE)`** when an item-authenticated medicine belongs to a recalled batch.
  - `CONSUMER_EXPERIENCE.md:95–96` specifies that Block 2 (`Safety alert` Card) and Block 3 (`Primary Verification Outcome Card`) are **both rendered simultaneously** (`"Always shown"`).
  - Displaying a positive **`Verified`** verdict card directly below a **`Safety alert`** card on a small mobile viewport creates high clinical risk that a shopper sees *"Verified"* and consumes a recalled contaminated batch.
- **Recommended Resolution (See `PO-DEC-02`):**
  - Maintain orthogonal **engine evaluation** (`D1–D4` vs. `D5`) so the evidence breakdown accurately records *"Product registration and pack serial code matched official records, AND batch X99 is under an active recall"*.
  - At the **consumer hero card level**, whenever `D5 == active_safety_alert`, suppress any positive primary badge (`Verified` or `Records match`) and render a single unmistakable hero state: **`Safety alert — do not use this batch`**.

### `CRIT-03` — Wave 1 Assumes Shared NAFDAC Jurisdiction Equals Shared Readiness While Production Has Zero Eligible Records
- **Where Found:** `CATEGORY_VERIFICATION_MATRIX.md` (§2 lines 23–26; §4 lines 52–56) and `ENGINEERING_ROADMAP.md` (§2 line 33; Phase E.1 line 103) vs. `prisma/seed.ts` (lines 68–103) and `src/data/officialSources.ts` (lines 73–122).
- **The Contradiction:**
  1. **Zero-record production reality:** `prisma/seed.ts` marks 100% of seeded records `isProductionEligible: false` (`unverified_record`, `historical_official_record`, or `synthetic_test_fixture`). Without a signed-off production seed (`OD-05`), automatic local verification in production has **0% hit rate** across all categories.
  2. **Intra-NAFDAC divergence inside Wave 1:**
     - `medicines` in `CATEGORY_VERIFICATION_MATRIX.md:26` merges `medicine`, `herbal`, and `device`. Yet Greenbook (`9,219` rows) supports name + active-ingredient + NRN search with clinical `Strengths`, whereas listed herbal remedies (`A7-xxxx` / `L` suffix) often lack single-molecule `mg` strengths (breaking `VERIFICATION_DECISION_MODEL.md` Table 4.1's mandatory strength rule!) and consumer medical devices follow different labelling rules.
     - `food`, `beverages`, and `water` rely on **NAPAMS**, which supports **exact NAFDAC Number lookup only** (zero name search). Moreover, empirical screenshot verification on 15 Dec 2026 tested **only one packaged food NRN (`A1-7128`)** (`NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md:21`); `beverage` and regional sachet `water` prefixes were marked `true` in `officialSources.ts:75–76` without logged test lookups, and sachet water suffers severe ink-smear OCR noise and omitted batch numbers.

### `CRIT-04` — Phase D Data Model Duplicates Existing Prisma Entities, Contradicts Its Own ER Diagram, and Misses `ShareRecord.verdict` Enum Failure
- **Where Found:** `EVIDENCE_DATA_MODEL.md` (§3 lines 168–239) vs. `prisma/schema.prisma` (lines 25–60, 117–219, 272–290).
- **Factual Schema Findings:**
  1. **`ongoing_renewal` check:** Confirmed **absent** from `prisma/schema.prisma:25–29` (`enum RegistryStatus` only has `active`, `inactive`, `unknown`). Adding `ongoing_renewal` additively is genuinely required.
  2. **Entity duplication:** Proposed `CanonicalProduct` + `ProductIdentifier` (`EVIDENCE_DATA_MODEL.md:182–204`) duplicate `RegistryRecord` (`prisma/schema.prisma:117–152`) and `ReferenceProduct` (`lines 154–175`), forcing a fragile dual-read/dual-write layer across three product tables before a single non-NAFDAC data feed is even licensed.
  3. **Internal diagram-vs-text contradiction:** `EVIDENCE_DATA_MODEL.md` Mermaid ER diagram (`lines 177, 180`) introduces `AlertAffectedTarget` and `VerificationEvidenceSnapshot` tables, while Section 3 prose (`lines 235, 254`) omits both, instead adding `affectedGtins String[]` / `affectedModelNumbers String[]` directly onto `Alert` and storing evidence JSON in `VerificationAudit.matchingEvidence`!
  4. **Premature operational tables:** `IngestionSyncRun` and `AlertIngestionStaging` (`lines 206–226`) have zero active automated callers while `NAFDAC_LIVE_LOOKUP = false` and `EP-01`..`03` remain unapproved.
  5. **Missed `ShareRecord.verdict` migration blocker:** `EVIDENCE_DATA_MODEL.md:238` proposes storing 30-day shares in Neon `ShareRecord` by adding `verdictPayload Json`, overlooking that `ShareRecord.verdict` (`prisma/schema.prisma:209`) is a non-nullable `Verdict` enum (`alert | number_problem | could_not_confirm | registered_matches`). Persisting Phase B outcomes (`verified | discrepancy_detected | unable_to_verify`) without mapping or extending `enum Verdict` will throw a Prisma constraint error.

### `CRIT-05` — Uncalibrated OCR/Regex Category Guesses Can Misroute Unlabelled Regulated Packs Into Non-Regulatory Profiles
- **Where Found:** `PRODUCT_REQUIREMENTS.md` (`FR-CLASS-01`, `FR-CLASS-02` lines 35–36), `CONSUMER_EXPERIENCE.md` (§2.3 line 63), and `SYSTEM_ARCHITECTURE.md` (line 95) vs. `src/lib/ocr/pack-parser.ts` (lines 31, 96) and `src/app/api/extract/route.ts` (line 103).
- **The Vulnerability:**
  - Actual code in `pack-parser.ts:96` classifies any OCR text containing `\bml\b` or `\bmg\b` as `'medicine'` (misclassifying `500ml` bottled water, `330ml` beverages, and liquid dish soap as medicines!), and `ExtractionSchema` defaults missing categories to `'food'` (`line 31`).
  - Under the new multi-category model (`VERIFICATION_DECISION_MODEL.md:70`), non-NAFDAC categories (`electronics`, non-biocide `household`, `other_packaged_goods`) set `regulatoryRequirement: 'optional_or_none'`. If Gemini Vision misclassifies a blurry, unnumbered food, cosmetic, or insecticide pack as `other_packaged_goods`, the decision engine silently excuses the missing NAFDAC registration number instead of flagging it! Conversely, misclassifying an electronics accessory as `food` shows an irrelevant NAFDAC NAPAMS handoff card.
- **Recommended Resolution:** Define a deterministic category-resolution precedence order (1. Matched authoritative DB record -> 2. Explicit printed statutory prefix [`NAFDAC`, `MANCAP`, `NCC`, `IMEI`, clinical dosage form] -> 3. User-selected category -> 4. AI Vision hint), remove `\bml\b` from medicine regex heuristics, require conservative fallback (`mandatory_nafdac` check or inline 1-tap category confirmation) whenever AI category confidence is uncertain and no identifier is present, and always display an inline `Checked as: [Category] · Change` control on `/result`.

---

## 2. Product Decisions Requiring Clarification (`[CRITICAL]` & `[IMPORTANT]`)

1. **Documentary Match Outcome Naming (`[CRITICAL]` — `PO-DEC-01`):** Should TrueLabel use a **4-Outcome Primary Model** (`Verified [Item Authenticated]`, `Records match [Pack Unauthenticated]`, `Discrepancy detected`, `Unable to verify`) + independent `Safety alert`, instead of forcing documentary matches into `Unable to verify`? *(Strongly recommended: 4-Outcome Primary Model.)*
2. **Hero Outcome Suppression Under Active Recall (`[CRITICAL]` — `PO-DEC-02`):** Confirm that an active `Safety alert` replaces/suppresses any positive primary badge (`Verified` / `Records match`) in the hero card while keeping identity/authentication findings visible in the evidence breakdown below.
3. **Canonical Category Enum Mapping (`[IMPORTANT]` — `PO-DEC-03`):** The strategy docs use 8 pluralized domain categories (`food`, `beverages`, `water`, `medicines`, `beauty_personal_care`, `electronics`, `household`, `other_packaged_goods`), while `prisma/schema.prisma:42–53` uses 10 singular values (`medicine`, `device`, `herbal`, `food`, `beverage`, `water`, `cosmetic`, `toothpaste`, `household`, `other`). Product Owner should confirm keeping existing granular DB enum values (adding `electronics` + `household_biocide` or `subCategory String?`) so `medicine` vs `herbal` vs `device` and `cosmetic` vs `toothpaste` do not lose regulatory precision!
4. **Uncertain Safety Alert Match Policy (`[IMPORTANT]` — `PO-DEC-04`):** Confirm that `affected_pack_name` recall matching when `batchNumber` is missing requires **both** brand alignment and specific product-variant token alignment (replacing bidirectional `.includes()` in `repository.ts:766`), and degrades to `Brand safety advisory` whenever a recall applies only to specific batches and the consumer's pack batch was unreadable/omitted! *(Crucial nuance: if NAFDAC recalls **Batch B12** of Brand X Syrup, and a consumer scans Brand X Syrup **without capturing the batch number**, showing a full `Safety alert` falsely condemns unaffected batches—it MUST render `"Batch check required: Specific batches of this product are under recall — enter your batch number to check"` rather than declaring an uncertain match recalled!)*
5. **Initial Pilot Category Scope & Curated Seed Ownership (`[CRITICAL]` — `PO-DEC-05` & `PO-DEC-06`):** Approve narrowing initial pilot launch (`Phase E.1a`) and designating accountable human reviewers (`verifiedBy`) to populate an initial audited production seed (`100–250` high-frequency SKUs) so production does not launch with `0` local records.

---

## 3. Audit of External Data-Source Assumptions (Review 3)

No spending, membership applications, or external partnership commitments are approved by Phase B. The table below strictly separates **Verified Facts**, **Empirical Research Findings**, **Proposed Phase C Enquiries**, and **Unverified Assumptions** found in `DATA_SOURCE_STRATEGY.md` and `OPEN_DECISIONS_AND_RISKS.md`:

| Source Group | Verified Facts (Proven in Code / Official Docs) | Empirical Research Findings (14–15 Dec 2026) | Proposed Phase C Enquiries (No Commitment Yet) | Unsupported / Unverified Assumptions Flagged in Docs |
|---|---|---|---|---|
| **NAFDAC Greenbook & NAPAMS** | • No public partner REST API or bulk download exists.<br>• `NAFDAC_LIVE_LOOKUP = false` enforced in code & tests (`DR-001`).<br>• Copyright `© NAFDAC 2025. All rights reserved.` applies. | • Greenbook web DataTables endpoint holds `9,219` drug/device/herbal rows (`B4-0953` verified).<br>• NAPAMS `/Home#verify` confirmed for packaged food `A1-7128` (*McVitie's Digestives*); support email is `napamssupport@nafdac.gov.ng`. | Written request to `napamssupport@nafdac.gov.ng` and `nafdac@nafdac.gov.ng` asking whether periodic read-only sync or official export is permitted. | • **Unverified:** That NAFDAC will grant sync permission to a private entity (`EP-01`/`EP-02`).<br>• **Unverified:** That NAPAMS `/Home#verify` resolves all `cosmetic`, `toothpaste`, `beverage`, `water`, and `household` biocide prefixes (`RG-01`). |
| **GS1 Nigeria / `Verified by GS1`** | • Local Modulo-10 GTIN & GS1 AI (`01`/`10`/`17`/`21`) parsing runs 100% locally in `gs1-traceability-provider.ts`.<br>• Public `Verified by GS1` web tool is rate-limited (~30/day) and prohibits scraping.<br>• Enterprise API requires active GS1 Nigeria corporate membership (`enquiries@gs1ng.org`). | • Standard retail barcodes (`GTIN`) identify brand-owner company prefix (`GCP`) and SKU identity only—never physical authenticity. | Exploratory enquiry to `enquiries@gs1ng.org` on data-recipient terms, pricing, and consumer-app eligibility (`OD-04`, **unapproved spend**). | • **Unsupported Assumption (`IMP-03`):** `DATA_SOURCE_STRATEGY.md:125` assumes GS1 Nigeria membership terms allow a public consumer app to query arbitrary third-party GTINs at low latency/cost, and assumes Nigerian local FMCG/electronics brands have high GTIN attribute completeness in GS1's global registry. |
| **SON (`MANCAP`, `SONCAP`, `PAM`)** | • SON operates `MANCAP` (local goods), `SONCAP` (imports), and `PAM` retail stickers.<br>• **No open public REST/SOAP API exists** on `son.gov.ng` or `mancap.son.gov.ng`. | • `mancap.son.gov.ng` hosts SON's certification portal; `son.gov.ng` lists ICT contact `mancap2@son.gov.ng`. | Manual browser inspection of `mancap.son.gov.ng` + written enquiry to `mancap2@son.gov.ng` (`EP-05`). | • **Unverified Secondary Detail (`IMP-04`):** `DATA_SOURCE_STRATEGY.md:73` & `CATEGORY_VERIFICATION_MATRIX.md:28` mention USSD `*281*...` and PAM SMS/app flows from secondary export guides; **not verified first-hand** on Nigerian mobile carriers. Must **not** be shown to users until manually tested. |
| **NCC (`Type Approval`)** | • NCC regulates radio/telecom equipment only (not passive cables, bulbs, or non-wireless appliances).<br>• NCC publishes a Type Approved Equipment List on `ncc.gov.ng`. | • Model-level type approval proves regulatory model clearance, never unit authenticity. | Manual mobile browser test of `ncc.gov.ng` Type Approval search (`RG-03`) + terms review. | • **Unverified Secondary Detail (`IMP-04`):** USSD `*315#` IMEI check (`DATA_SOURCE_STRATEGY.md:88`) has **not** been tested first-hand or verified for reuse terms. |
| **NAFDAC MAS Vendors (`38351`, `38353`, `38120`, `20966`, `1393`)** | • All 5 shortcodes are represented individually in `mas-authentication-provider.ts` (`C-01` remediation).<br>• No public MAS API exists; PINs are single-use secrets masked as `[PROTECTED_PIN]`. | • Only participating medicines carry MAS scratch panels; brand-name heuristics are unsafe and removed. | Defer bilateral vendor API outreach (Sproxil, mPedigree, etc.) to Phase F (`EP-06`). | • **Minor Classification Conflict:** `DATA_SOURCE_STRATEGY.md:136` dual-tags MAS as `official_regulatory / manufacturer_supplied`, violating `EVIDENCE_TAXONOMY.md:33` (single `SourceClassification` rule). |
| **Safety & Recall Sources (NAFDAC, FCCPC, Brand)** | • NAFDAC recall matching (`batch_number`, `affected_pack_name`, `brand_only`) and strict URL provenance (`alert-provenance.ts`) are implemented.<br>• `officialSources.ts:107` currently marks `alerts` link `"UNVERIFIED"`. | • `nafdac.gov.ng` WP category `29` holds `~403` unstructured HTML prose alert posts requiring human batch extraction. | Manual human curation of top recent NAFDAC & FCCPC recalls; written enquiry to `sf.alert@nafdac.gov.ng` before any automated WP polling. | • **Contradiction (`IMP-07`):** `alert-provenance.ts` currently hard-blocks all non-`nafdac.gov.ng` hosts (`PRIMARY_APPROVED_NAFDAC_ALERT_DOMAINS`), which is acknowledged in `DATA_SOURCE_STRATEGY.md:180` for future `fccpc.gov.ng`/`son.gov.ng` expansion, **provided** explicit notice-path slug rules are researched for FCCPC/SON first (their URL structures have not yet been audited!). |

---

## 4. Recommended Specification & Architectural Corrections

Before marking Phase B approved, apply these targeted corrections across `docs/product-strategy/`:

1. **Adopt a 4-State Primary Outcome Model + Independent Safety Plane (`VERIFICATION_DECISION_MODEL.md`, `PRODUCT_REQUIREMENTS.md`, `CONSUMER_EXPERIENCE.md`):**
   - **Independent Top Plane:** `Safety alert` (`active_safety_alert` | `batch_check_required_on_recalled_product` | `brand_safety_advisory` | `none_matched`). When `active_safety_alert` fires, suppress positive primary badges below it (`CRIT-02`).
   - **Primary Outcome Plane (when no active recall applies):**
     1. **`Verified` (`item_verified`):** Authorised item-level authentication (`Family D`) + matched identity + valid regulatory standing + unexpired pack.
     2. **`Records match — pack not authenticated` (`documentary_match`):** Active (or `ongoing_renewal`) official regulatory/certification or verified brand/GS1 record matches pack identity, unit strength, and label checks (including valid `user_entered_official` handoff matches with explicit user-entry date attribution!), **always** accompanied by the permanent copied-number/barcode caveat (`CRIT-01`).
     3. **`Discrepancy detected` (`discrepancy_detected`):** Material identity, unit-strength, license-expiry, GTIN check-digit/company-owner, or replayed/invalid-PIN conflict.
     4. **`Unable to verify` (`unable_to_verify`):** Partial-index miss awaiting handoff, identifier-only lookup without pack product name (`RECORD_FOUND_PACK_UNCOMPARED`), unreadable input, unconfirmed category without records, or temporary service outage.
2. **Tighten Recall Matching Against Uncertain Pack Matches (`VERIFICATION_DECISION_MODEL.md` §3.4 & `SYSTEM_ARCHITECTURE.md`):**
   - When an alert specifies concrete `batchNumbers` and the consumer's pack has **no batch number extracted/entered** (even if `affectedPackNames` matches!), **do not** declare a confirmed batch recall; display a high-visibility **`Recall check — enter batch number`** warning listing the exact recalled batches so the shopper checks the flap immediately without false-positive panic (`PO-DEC-04`). Reserve batch-less `active_safety_alert` triggers strictly for **product-wide bans/withdrawals** (where *all* batches of that named product/pack are recalled or banned).
3. **Make Expiry & Clinical Rules Strictly Sub-Category Aware (`CATEGORY_VERIFICATION_MATRIX.md` & `VERIFICATION_DECISION_MODEL.md`):**
   - Evaluate printed expiry (`DR-003`) whenever an explicit `EXP` / `Best Before` date appears on *any* pack (covering dry-cell batteries in `electronics`), while **never** requiring an expiry date on non-expiring durables (`electronics`, general `household`, `other_packaged_goods`).
   - Separate `medicine` (requires unit-aware `strength` when applicable to dosage form), `herbal` (NAFDAC `A7-xxxx` / `L` listing caveat; multi-herb composition without single-molecule `mg` requirement), and `device` (model/sterility/expiry check without drug strength requirement).
4. **Resolve Cross-Document Consistency Defects (Review 6):**
   - Preserve existing granular Prisma `Category` values (`medicine`, `device`, `herbal`, `food`, `beverage`, `water`, `cosmetic`, `toothpaste`, `household`, `other`) + additive `electronics`, mapping them cleanly to the 8 consumer-facing category groups in UI selectors without lossy reverse-mapping.
   - Remove phantom ER-diagram-only tables (`AlertAffectedTarget`, `VerificationEvidenceSnapshot`) from `EVIDENCE_DATA_MODEL.md:177,180`.
   - Assign MAS vendors a single deterministic `SourceClassification` (`official_certification` or `authorised_authentication_service`—recommended: keep the 8 classifications clean by classifying NAFDAC-mandated MAS gateways under `official_certification` when statutory-mandated, and OEM webhooks under `manufacturer_supplied`).
   - Standardize GS1 positive cache TTL across `EVIDENCE_TAXONOMY.md` and `DATA_SOURCE_STRATEGY.md` to `24h` Redis cache / `90d` DB staleness window.
   - Require TrueLabel human reviewer co-sign on all `manufacturer_supplied` safety withdrawal notices in Phase F (`OD-06` Option B).

---

## 5. Category Rollout Feasibility & Recommended Initial Pilot Scope (Review 2)

### 5.1 Factual 8-Category Operational Readiness Matrix (As of 16 Dec 2026)

| Category | Runs Automatically in Code Today | Depends on Manual Official-Portal Handoff Today | Requires Authorised Data Sync / Licence | Requires Manufacturer / MAS Vendor Participation | Currently Unavailable in Nigeria |
|---|---|---|---|---|---|
| **1. Human Medicines (`medicine`)** | Gemini OCR; unit-aware strength comparator; `ongoing_renewal` & `applicant != manufacturer` logic; local GS1 AI (`01`/`10`/`17`/`21`) & GTIN check-digit parser; 5-vendor MAS shortcode detection + SMS instructions; explicit expiry parser; local DB lookup *(0 prod rows seeded)*. | **Greenbook** (`greenbook.nafdac.gov.ng` — **verified 15 Dec 2026**, supports NRN & drug-name search). | Greenbook `9,219`-row scheduled mirror (`EP-01`); curated human-audited medicine seed (`OD-05`); GS1 `Verified by GS1` API (`EP-04`). | Live in-app MAS PIN verification (`EP-06`); GS1 `Scan2Verify` serialized EPCIS (`AI 21`). | Routine batch-level registry for non-recalled medicines. |
| **2. Packaged Dry Foods (`food`)** | Gemini OCR; NRN syntax validation; identity matching; explicit expiry parser (`DR-003`); GTIN check-digit validation; local DB & recall lookup *(0 prod rows seeded)*. | **NAPAMS** (`registration.nafdac.gov.ng/Home#verify` — **verified 15 Dec 2026** via `A1-7128`; **NRN-only lookup, no name search**). | NAPAMS sync/export permission (`EP-02`); human-audited top staple food seed (`OD-05`); GS1 GTIN API (`EP-04`). | Brand-enrolled SKU catalogues & promotional/security QR codes (Phase F). | Routine batch registry; physical food quality/adulteration check from label alone. |
| **3. Beverages (`beverage`)** | Same local parsers & expiry checks as Food *(0 prod rows seeded)*. | **NAPAMS** *(marked `true` in `officialSources.ts:75`, though needs 1 logged beverage NRN test lookup to confirm legacy `01-`/`08-` prefixes)*. | NAPAMS permission (`EP-02`); human-audited beverage seed; GS1 GTIN API (`EP-04`). | Spirit/beverage neck-seal QR/PIN verification APIs (Phase F). | Chemical/alcohol content authentication (crucial risk for refilled genuine spirit bottles!). |
| **4. Packaged Water (`water`)** | Local NRN, identity & expiry parsers *(0 prod rows seeded)*. *High OCR failure risk on wet/crumpled LDPE sachets.* | **NAPAMS** *(marked `true` in `officialSources.ts:76`; regional sachet water NRN coverage unlogged)*. | NAPAMS permission (`EP-02`); curated bottled water brand seed. | Virtually none on sachets; rare on bottled water. | Batch tracking on sachets; microbiological water safety verification. |
| **5. Beauty & Personal Care (`cosmetic`, `toothpaste`)** | Local NRN, identity, GTIN check-digit & expiry parsers *(0 prod rows seeded)*. | **Unconfirmed (`false` in `officialSources.ts:77–78`)** — `OfficialCheckCard` handoff `not_found` rule disabled until manual owner NAPAMS test (`RG-01`). | NAPAMS cosmetic coverage confirmation + sync permission; curated banned-cosmetic recall list; GS1 GTIN API. | Skincare/grooming brand QR/scratch authentication (Phase F). | Ingredient laboratory screening for undeclared mercury/steroids unless named in an official alert. |
| **6. Household Products (`household`)** | OCR + recall matching only (**currently hard-blocked from positive registration verdicts in `verdict-engine.ts:1186`!**). | **Blocked / Unconfirmed** (`false` in `officialSources.ts:81`; disinfectant Greenbook vs NAPAMS split unmapped). | Subtype split (NAFDAC biocide vs SON general cleaner); SON `MANCAP` & NAFDAC permissions; GS1 GTIN API. | Agrochemical/insecticide brand scratch seals & Business SKU catalogues. | Universal registration requirement for non-biocide household wares. |
| **7. Electronics & Electrical (`electronics`)** | **None yet** (not in `ProductCategory` or `ExtractionSchema`; only raw GTIN check-digit works if entered as `other`). | **None yet** (`ncc.gov.ng` Type Approval & `mancap.son.gov.ng` not yet verified in `officialSources.ts`). | Category profile removing NAFDAC requirement; GS1 GTIN API (`EP-04`); NCC/SON terms review (`EP-05`, `RG-03`); curated FCCPC recalls. | OEM charger/power-bank/cable serial verification APIs (Anker, Oraimo, etc. — Phase F); SON PAM integration. | Universal government registry covering all passive accessories; clone detection without OEM serials. |
| **8. Other Packaged Goods (`other`)** | Generic OCR + GTIN check-digit parser only. | None (no single statutory register applies). | GS1 `Verified by GS1` API (`EP-04`); FCCPC general product recalls. | TrueLabel Business manufacturer SKU enrolment (Phase F). | Statutory product registration (not applicable to many general goods). |

### 5.2 Recommended Realistic Initial Pilot Scope (`Phase E.1a`)

Do **not** launch all four Wave 1 categories + herbals/devices on Day 1 with an empty production database. Launch a focused, high-trust **Initial Pilot (`Phase E.1a`)**:

1. **Pilot Categories:**
   - **Human Pharmaceutical Medicines (`medicine` only)** — *explicitly holding `herbal` and `device` in `Unable to verify / beta` until dedicated sub-profiles are tested.*
   - **Packaged Foods & Bottled/Canned Beverages (`food`, `beverage`)** — *explicitly holding **Sachet Water** out of marketing claims until field OCR benchmarks confirm acceptable read rates on LDPE sachets and regional water NRNs are verified on NAPAMS.*
2. **Mandatory Pre-Pilot Data Baseline (No External API Needed):**
   - Human-curate and dual-auditor sign off (`verifiedBy`, `verifiedAt`) **150–250 highest-frequency Nigerian retail SKUs** (`100` essential OTC/antimalarial/antibiotic/pediatric medicines verified from Greenbook + `100–150` top packaged foods, infant cereals, milks, and beverages verified from NAPAMS) plus **30–50 active NAFDAC public recall alerts** into Neon, so everyday scans resolve in `< 100 ms` automatically while long-tail items seamlessly use the verified Greenbook/NAPAMS `OfficialCheckCard` handoff!

---

## 6. Minimum Viable Architecture & Data-Model Priorities (Reviews 4 & 5)

To deliver maximum reliability without speculative over-engineering, reorder and slim Phase C/D into three pragmatic engineering priorities:

### Priority 1 — Immediate Serverless & Security Hygiene (Zero External Dependencies; Do Not Gate Behind External Outreach)
1. **Fix Volatile Serverless Stores (`DM-GAP-01`):**
   - Back `src/lib/server/scan-store.ts` with **Upstash Redis** (`tl:scan:{id}`, `EX 1800`, 30-minute TTL; in-memory fallback only in `NODE_ENV === 'test'`).
   - Back `src/lib/server/share-store.ts` with **Neon PostgreSQL `ShareRecord`** (`30-day` `expiresAt`, indexed `tokenHash`), adding `verdictPayload Json?` and updating `enum Verdict` additively so 30-day share links survive Vercel cold starts.
2. **Eliminate Orchestrator Bypasses & Unverified Links:**
   - Route `PATCH /api/scans/[id]/confirm` through `VerificationOrchestrator.verify()` and retire/delegate `GET /api/lookup`.
   - Replace hardcoded `nafdac@nafdac.gov.ng` / `primus.nafdac.gov.ng` in `src/app/report/page.tsx` with `getVerifiedOfficialSources(category, 'report')`.
3. **Fix Deterministic Category Classification Guards (`CRIT-05`):**
   - Fix `\bml\b` medicine misclassification in `src/lib/ocr/pack-parser.ts:96`; implement deterministic signal precedence (DB record -> statutory identifier syntax -> user selection -> AI hint) + 1-tap category switcher on `/result`.

### Priority 2 — Minimum Viable Additive Schema Evolution (Defer Redundant Tables)
Instead of adding 6 new tables in Phase D, execute **one small, 100% additive Prisma migration**:
1. `enum RegistryStatus`: add `ongoing_renewal` (plus `suspended`, `revoked`).
2. `enum Category`: add `electronics` (keeping existing 10 granular categories intact).
3. `enum Verdict`: add new primary outcome codes (`item_verified`, `documentary_match`, `discrepancy_detected`, `unable_to_verify`) alongside legacy values for backward compatibility.
4. `model RegistryRecord`: add `normalizedRegistrationNumber String?` (`@@index([normalizedRegistrationNumber])`), `authority String @default("NAFDAC")`, and `identifierScheme String @default("NAFDAC_NRN")`—allowing SON `MANCAP`, NCC `Type Approval`, and GS1 `GTIN` records to live cleanly in the proven, provenance-gated `RegistryRecord` table without creating `CanonicalProduct` or `ProductIdentifier` yet!
5. `model Alert`: add `authority String @default("NAFDAC")`, `sourceClassification String @default("official_regulatory")`, `isProductWideRecall Boolean @default(false)`, `affectedGtins String[]`, and `affectedModelNumbers String[]`.
- **Explicitly Defer From Phase D:** `CanonicalProduct`, `ProductIdentifier`, `AlertAffectedTarget`, `VerificationEvidenceSnapshot`, `IngestionSyncRun` (defer until `EP-01`/`EP-02` grants written sync permission), and `AlertIngestionStaging` (defer until `EP-03` grants automated polling permission).

### Priority 3 — Clear Redis vs. Neon Responsibility Boundary
- **Upstash Redis (Ephemeral Only):** Per-IP sliding-window rate limits (`10/min` OCR, `30/min` verify, `15/min` share, `5/10min` PINs), `30m` active scan state, `12–24h` positive read-through cache, `15m` negative cache, `1h` alert list cache, and **`0s` never-cache** on `Family D` PIN/serial checks. Losing Redis never loses durable data.
- **Neon PostgreSQL (Durable Truth & Audit Only):** Provenance-verified `RegistryRecord` / `RegistrySource` / `ReferenceProduct` / `Alert` data, durable 30-day `ShareRecord` receipts, 90-day sanitized `VerificationAudit`, and privacy-safe `Event` / `ExtractionLog` telemetry.

---

## 7. Consolidated Product-Owner Decision Register

The table below consolidates every item requiring explicit Product Owner sign-off, ordered by severity gate:

| Decision ID | Severity | Topic & Question for Product Owner | Recommended Decision | Blocks Phase |
|---|---|---|---|---|
| **`PO-DEC-01`** | **Critical** | **Documentary Match Primary Outcome (`CRIT-01`):** Approve 4 primary outcomes (`Verified [Item Authenticated]`, `Records match — pack not authenticated`, `Discrepancy detected`, `Unable to verify`) + independent `Safety alert`, instead of labelling valid NAFDAC/handoff matches `Unable to verify`? | **Approve 4-Outcome Primary Model** with permanent copied-identifier caveat on `Records match`. | **Phase B Exit (`Gate B-Exit`)** |
| **`PO-DEC-02`** | **Critical** | **Recall Hero Precedence (`CRIT-02`):** Confirm that an active `Safety alert` suppresses positive `Verified` / `Records match` badges in the primary hero card while retaining identity/auth details in *"What we checked"*? | **Approve suppression of positive hero badge on active recall.** | **Phase B Exit (`Gate B-Exit`)** |
| **`PO-DEC-03`** | **Critical** | **Initial Pilot Scope (`CRIT-03`):** Approve focusing initial pilot (`Phase E.1a`) on **Human Medicines (`medicine`) + Packaged Foods & Bottled/Canned Beverages (`food`, `beverage`)**, holding `herbal`, `device`, `sachet water`, and Waves 2–4 until targeted readiness checks pass? | **Approve focused `Phase E.1a` pilot scope.** | **Phase B Exit (`Gate B-Exit`)** |
| **`PO-DEC-04`** | **Critical** | **Minimum Viable Schema Scope (`CRIT-04`):** Approve slimming Phase D schema changes to additive columns/enums on existing `RegistryRecord`, `Alert`, and `ShareRecord` tables—deferring `CanonicalProduct`, `ProductIdentifier`, `IngestionSyncRun`, and `AlertIngestionStaging`? | **Approve slimmed additive Phase D schema.** | **Phase B Exit (`Gate B-Exit`) & Phase D** |
| **`PO-DEC-05`** | **Critical** | **Deterministic Category Fallback (`CRIT-05`):** Confirm that AI-guessed categories cannot silently disable NAFDAC checks on unnumbered packs without deterministic signal evidence or user confirmation? | **Approve conservative category precedence + inline `/result` category switcher.** | **Phase B Exit (`Gate B-Exit`)** |
| **`PO-DEC-06`** | **Important** | **Uncertain Batch Recall Matching (`IMP-01`):** When a recall targets specific batches of a product and the user's pack batch was omitted/unreadable, show **`Recall check — enter batch number`** instead of an uncertain full `Safety alert` (unless `isProductWideRecall == true`)? | **Approve batch-required prompt for batch-specific recalls.** | **Before Phase D / E.1** |
| **`PO-DEC-07`** | **Important** | **Human-Audited Seed Curation (`OD-05`):** Approve two-person human audit workflow (`curator` + `verifier`) to verify and seed top 150–250 Nigerian medicines & staple foods from public official portals? | **Approve internal curation SOP** so production has >0 eligible local records. | **Phase C** |
| **`PO-DEC-08`** | **Important** | **GS1 Nigeria Exploratory Enquiry (`OD-04`, `IMP-03`):** Authorize **non-binding enquiry only** to `enquiries@gs1ng.org` to confirm consumer-app data-recipient eligibility, Nigerian GTIN coverage, and pricing (zero spend approved today)? | **Approve non-binding enquiry only; keep Wave 3 functional without GS1 API if terms are prohibitive.** | **Phase C** |
| **`PO-DEC-09`** | **Important** | **Legacy Route Retirement (`OD-02`) & Immediate Serverless Hygiene (`IMP-06`):** Approve executing Redis `scan-store`, Neon `ShareRecord`, `/report` verified-source wiring, and `GET /api/lookup` retirement immediately without waiting for external regulatory replies? | **Approve immediate infrastructure hygiene track after `Gate B-Exit`.** | **Start of Phase D** |
| **`PO-DEC-10`** | **Deferred** | **Monospace/Slashed-Zero Plate Font (`OD-03`) & Brand Recall Co-Sign (`OD-06`):** Optional tabular/slashed-zero font for `.tl-number-plate-value` before Wave 3 electronics; mandatory human co-sign on Phase F manufacturer withdrawal notices. | **Defer font test to Wave 3 (`Phase E.3`); enforce human co-sign in Phase F.** | **Phase E.3 / Phase F** |
