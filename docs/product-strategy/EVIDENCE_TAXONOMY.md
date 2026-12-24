# TrueLabel Evidence Taxonomy

> **Document Role:** Canonical Definition of the Five Evidence Families, Eight Source Classifications, Freshness Windows, Provenance Gates & Failure Semantics  
> **Cross-References:** [`DATA_SOURCE_STRATEGY.md`](./DATA_SOURCE_STRATEGY.md) · [`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md) · [`EVIDENCE_DATA_MODEL.md`](./EVIDENCE_DATA_MODEL.md)

---

## 1. Core Epistemological Principle

**[Approved Direction]** Product verification is not a binary lookup against a single table; it is the structured evaluation of independent classes of documentary, structural, and cryptographic/serialized evidence. Each evidence family answers a **specific, bounded question** and carries strict limits on what it can never establish on its own.

```mermaid
flowchart LR
    Pack["Consumer Input (Scan Photo / Barcode / Typed Fields)"]
    Pack --> F1["Family A: Regulatory Evidence"]
    Pack --> F2["Family B: Product Identity Evidence"]
    Pack --> F3["Family C: Packaging & Label Evidence"]
    Pack --> F4["Family D: Authentication Evidence"]
    Pack --> F5["Family E: Safety Intelligence (Independent Plane)"]

    F1 --> Engine["Category-Aware Deterministic Decision Engine"]
    F2 --> Engine
    F3 --> Engine
    F4 --> Engine
    Engine --> Outcome["Primary Outcome (4): Verified | Records match — pack not authenticated | Discrepancy detected | Unable to verify"]
    F5 --> Safety["Independent Safety Plane (3 Availability States): 1. Active Safety alert (Suppresses Positive Hero) | 2. Checked — No Matching Alert (+ Advisory/Batch-Prompt) | 3. Safety Check Unavailable / Inconclusive"]
```

---

## 2. The Eight Source Classifications (Trust Hierarchy)

Every evidence item entering TrueLabel must be tagged with exactly one canonical `SourceClassification`. Lower-trust classifications may **never** impersonate or silently upgrade into higher-trust classifications:

| Rank | `SourceClassification` | Definition | Examples | Trust Boundary & Governance Rule |
|---|---|---|---|---|
| **1** | `official_regulatory` | Statutory registration, licensing, or enforcement records published by a government regulator under legal mandate. | NAFDAC Greenbook, NAFDAC NAPAMS, NAFDAC iRIMS, NCC Type Approval Register, NAFDAC/FCCPC official recall bulletins. | Highest authority for statutory licensing and regulatory recalls. Requires verified domain provenance (`nafdac.gov.ng`, `ncc.gov.ng`, `fccpc.gov.ng`) and human/partner audit trail. |
| **2** | `official_certification` | Standards conformity, statutory quality mark, or regulator-mandated serialization gateway. | SON `MANCAP` / `SONCAP` / `PAM` records; NAFDAC-mandated MAS vendor gateways (`PharmaSecure`, `Sproxil`, `Savanté`, `Kezzler`, `mPedigree` when formally integrated). | Authoritative for conformity assessment or regulator-mandated security codes; never treated as a NAFDAC drug/food marketing license unless cross-linked. |
| **3** | `manufacturer_supplied` | Product master data, packaging specifications, batch validity, or serialized item authentication provided directly by a verified brand owner / Marketing Authorization Holder. | Enrolled SKU catalogue in TrueLabel Business; OEM serial/QR verification API (`ManufacturerVerificationAdapter`); official manufacturer recall notice. | Authoritative for brand-owned SKU specs and item serialization, **never** presented as independent government regulatory approval (`BUSINESS_PLATFORM_STRATEGY.md` §4). |
| **4** | `authorised_distributor` | Product, import-lot, or serial records supplied by a distributor holding verifiable written brand-owner authorization for Nigeria. | Nigerian sole-importer batch/serial manifest enrolled with documentary proof of agency. | Scoped strictly to covered brands/territories; cannot override `official_regulatory` or `manufacturer_supplied` records. |
| **5** | `gs1_identifier_service` | Global Trade Item Number (GTIN) allocation, company prefix ownership (`GCP`), and trade-item attribute records from GS1 member organizations. | GS1 Nigeria / `Verified by GS1` / National Product Catalog (`gs1ng.org`, `gs1.org`); NAFDAC-GS1 `Scan2Verify` EPCIS gateway. | Establishes GTIN structural validity and licensee company identity; **not** proof of regulatory approval or physical pack authenticity unless backed by serialized EPCIS item verification. |
| **6** | `independently_collected` | Physical pack reference cards or public-record snapshots manually audited and signed off by TrueLabel's internal regulatory/QA curation team. | `ReferenceProduct` pack checklists (`prisma/schema.prisma`); human-audited statutory snapshots with `verifiedBy` + `verifiedAt`. | Must carry field-level provenance (`sourceUrl`, `retrievedAt`, `verifiedBy`, `verifiedAt`) and respect 90-day freshness decay. |
| **7** | `user_reported` | Information transcribed by the consumer from an official portal during a guided browser handoff (`OfficialCheckCard`) or submitted in a suspicious-product report. | `OfficialCheckInput` (`user_entered_official` tier); `/report` submissions. | Valid **only** for the active user's session and explicitly attributed share receipt (*"Based on the NAFDAC result you entered on [date]"*). **Never** ingested automatically into the global database for other users. |
| **8** | `ai_extracted_or_inferred` | Structured text, category predictions, or field values read from a consumer photograph by Gemini Vision or heuristic regex parsers. | `POST /api/extract` output (`ExtractionSchema`); `parsePackText()`. | **Untrusted observation layer only.** Represents *"what the camera appeared to read from the box"*—never treated as an external verification source. |

---

## 3. Specification of the Five Evidence Families

### Family A: Regulatory Evidence (`regulatory`)

- **Core Question Answered:** *"Does an applicable statutory registration, marketing authorization, or conformity certification record exist for this product or identifier, and what is its current legal status?"*
- **What It Can Establish:**
  - Whether a NAFDAC registration number (`NRN`), SON `MANCAP` certificate number, or NCC `Type Approval` record exists in the checked register.
  - Which product name, category, dosage form/strength, manufacturer, or local `Applicant` is legally tied to that registration number.
  - Whether the authorization is `active`, in `ongoing_renewal` (e.g., Greenbook `B4-0953`), or `expired`/`inactive`/`revoked`.
- **What It Cannot Establish:**
  - That the physical pack in the consumer's hand was actually produced by the registered manufacturer (counterfeiters routinely print valid, active registration numbers on fake cartons).
  - Chemical purity, potency, cold-chain storage integrity, or safety of contents.
  - That a product is unregistered merely because it is absent from a *partial* local seed list (`sourceCoverage: 'partial'`).
- **Permitted Source Types:** `official_regulatory`, `official_certification`, `independently_collected` (human-audited official snapshots), and—strictly with session-scoped user attribution—`user_reported` (`OfficialCheckInput`). (`manufacturer_supplied` claims of registration numbers must be cross-verified against official records before being labelled `official_regulatory`.)
- **Source Reliability:** High when retrieved from an audited synced mirror or official API (`independently_verified_official`); medium-conditional when user-transcribed via `OfficialCheckCard` (protected by exact-number confirmation and category-register matching).
- **Freshness Requirements:**
  - **Standard window:** `<= 90 days` from `lastVerifiedAt` / `retrievedAt` (`src/domain/evidence-validation.ts`).
  - **Stale behaviour (`> 90 days`):** Record remains visible as historical context, `sourceFresh` gate fails (`false`), stale-data notice is displayed, and record **cannot** satisfy a `Verified` outcome without fresh confirmation.
- **Failure & Unavailable-Source Behaviour:** Database timeout, unconfigured partner API, or `NAFDAC_LIVE_LOOKUP = false` yields `status: 'unavailable'` (or triggers `OfficialCheckCard` handoff on partial-index miss). Never maps to `Discrepancy detected`.
- **Provenance Requirements:** Exact approved statutory domain (`HTTPS`, port `443`, path specificity), `sourceId`, `sourceUrl`, `retrievedAt`, `verifiedAt`, accountable `verifiedBy` (rejecting generic placeholders), `sourceCoverage` (`complete` | `partial` | `none`), and field-level provenance (`registrationNumber`, `productName`, `manufacturer` or `applicant`).

---

### Family B: Product Identity Evidence (`product_identity`)

- **Core Question Answered:** *"Do the product attributes supplied by the consumer (name, brand, maker/applicant, GTIN, model, active ingredients, strength) correspond to a known, coherent product definition?"*
- **What It Can Establish:**
  - Alignment or material conflict between observed pack identity and an authoritative product record (regulatory record, GS1 GTIN registry entry, or verified manufacturer SKU catalogue).
  - Whether a scanned GTIN-8/12/13/14 has a mathematically valid Modulo-10 check digit and belongs to the GS1 Global Company Prefix (`GCP`) of the printed brand owner (when `Verified by GS1` or enrolled catalogue data is available).
  - Unit-exact clinical strength correspondence for medicines (`20mg/120mg` == `20 mg, 120 mg`; `500mcg` != `500mg`; `20mg` != `20mg/120mg`).
  - Lookalike brand/product name collisions (`LOOKALIKE_NAME` edit-distance detection).
- **What It Cannot Establish:**
  - Physical authenticity of an individual item (barcodes, brand names, and ingredient tables are publicly visible and trivially photocopyable).
  - Regulatory compliance in Nigeria (a genuine foreign product in `Verified by GS1` may still lack NAFDAC registration for Nigerian retail sale).
- **Permitted Source Types:** `official_regulatory`, `official_certification`, `gs1_identifier_service`, `manufacturer_supplied`, `authorised_distributor`, `independently_collected`.
- **Source Reliability:** High for multi-attribute matches (`identifier + productName + maker/applicant + strength`); low for single-attribute or name-only matches (name-only matches provide informational reference only and never confirm an uninspected pack identifier).
- **Freshness Requirements:** `24h` Redis read-through cache / `<= 90 days` DB freshness for regulatory and GS1 identity mirrors; `<= 180 days` for static manufacturer SKU master attributes (immediately invalidated upon brand packaging revision notice).
- **Failure & Unavailable-Source Behaviour (`Safeguard A`):** Every provider separates `positive_match`, `negative_match`, `no_record_found`, `source_unavailable`, `access_denied`, `stale_data`, `unsupported_query`, and `inconclusive_result`. Missing optional pack attributes evaluate to `'not_provided'` (tri-state matching). Missing *mandatory* identity fields (such as missing `productName`, or unparseable medicine strength) evaluate to `inconclusive_result` -> `Unable to verify`.
- **Provenance Requirements:** Attribute-level mapping recording which source supplied each reference field (`productName`, `brand`, `manufacturer`, `applicant`, `gtin`, `strength`, `modelNumber`) and exact matcher version (`matchingRuleVersion`).

---

### Family C: Packaging and Label Evidence (`packaging_label`)

- **Core Question Answered:** *"Is the observed physical packaging internally consistent, legible, unexpired, and faithful to expected category and product labelling rules?"*
- **What It Can Establish:**
  - Printed shelf-life status (`isExpired`, `isFutureMfg`, chronological `MFG >= EXP` inconsistency, or 6-digit date ambiguity such as `131026`).
  - Identifier format validity for the detected category (e.g., malformed NAFDAC NRN syntax, invalid GTIN check digit, cross-category NRN prefix anomaly, or mismatch between human-readable barcode digits and GS1 DataMatrix `AI (01)`/`(10)`/`(17)` payload).
  - Consistency against audited `ReferenceProduct` packaging checklists (expected dosage form, net pack size variants, mandatory hazard or storage statements, or absence of prohibited claims).
- **What It Cannot Establish:**
  - **OCR fallibility rule:** An OCR extraction error (glare, crumpled sachet, curved bottle) is **not** proof of counterfeiting; conversely, clean, well-spelled typography is **not** proof of authenticity.
  - Visual similarity of a carton photograph does not prove the pack was printed on an authorised line.
- **Permitted Source Types:** `ai_extracted_or_inferred` (observed input, tagged with field confidence), user-confirmed/edited pack fields, local deterministic validators (`date-validation.ts`, `registration-validation.ts`, `gs1-traceability-provider.ts`), compared against `independently_collected` (`ReferenceProduct`) or `manufacturer_supplied` packaging specifications.
- **Source Reliability:** Deterministic validators (GTIN Modulo-10, explicit date chronology after user disambiguation) have high structural reliability; raw Vision OCR text has variable reliability and must allow one-tap user correction whenever a discrepancy is flagged.
- **Freshness Requirements:** Pack observation is real-time (`observationTimestamp` = current scan); `ReferenceProduct` visual/label templates require review every `<= 180 days` so legitimate brand redesigns are not misflagged as discrepancies (brands frequently update pack artwork while keeping the same NRN/GTIN).
- **Failure & Unavailable-Source Behaviour:** Unreadable photo, low OCR confidence on critical characters, or unresolved 6-digit expiry ambiguity routes to targeted user confirmation or `Unable to verify`—never auto-accusing a blurry photo of being a discrepant pack.
- **Provenance Requirements:** Must record `extractionSource` (`gemini_vision` | `barcode_decoder` | `manual_user_entry`), model & prompt/schema version (`ExtractionLog`), whether each critical field was user-edited, and authoritative server UTC date used for expiry evaluation.

---

### Family D: Authentication Evidence (`authentication`)

- **Core Question Answered:** *"Does an authorised manufacturer, brand owner, statutory authentication mark system, or serialization provider recognise this specific item, one-time hidden code, or enrolled lot?"*
- **What It Can Establish:**
  - **Item-level authentication (Strongest):** Whether a unique, one-time hidden PIN (e.g., NAFDAC MAS scratch panel, SON `PAM` code, or brand security seal) or serialized GS1 DataMatrix (`AI 01 + AI 21`) is recognized as valid and *not previously consumed/cloned* by the authorised verification server.
  - **Replay / Cloning anomaly:** Whether a single-use code has already been queried multiple times (`already_verified` / scan-velocity anomaly), indicating potential code cloning or grey-market reuse.
  - **Manual external guidance:** When TrueLabel detects a participating MAS provider printed on a medicine pack (`PharmaSecure 38351`, `Sproxil 38353`, `Savanté 38120`, `UBQ-t/Kezzler 20966`, `mPedigree 1393`) or SON `PAM` sticker without a live API integration, it establishes the exact consumer SMS/USSD verification path *without* claiming TrueLabel performed the authentication.
- **What It Cannot Establish:**
  - Open, uncovered 2D QR codes or plain printed serial numbers (without a scratch-off layer or cryptographic challenge) can still be copied 1-to-1 onto small batches of fakes unless velocity/first-scan anomaly detection flags duplicates.
  - An ordinary 1D EAN-13 retail barcode (`GTIN` without unique item serialization) **never** belongs to Family D; it belongs strictly to Family B (`product_identity`).
  - Item authentication by a brand owner does not substitute for statutory NAFDAC/SON registration if the product is legally required to hold one.
- **Permitted Source Types:** `manufacturer_supplied` (enrolled OEM/brand authentication APIs), `official_regulatory` / `official_certification` authentication gateways (authorised MAS vendor APIs, authorised SON PAM verification, NAFDAC-GS1 `Scan2Verify` EPCIS).
- **Source Reliability:** Very High for live server-verified hidden one-time codes (`hidden_pin_api`); Medium-High for serialized DataMatrix with scan-count tracking; Informational-Only (`manual_external_guidance`) when guiding the consumer to send an SMS themselves.
- **Freshness Requirements:** **Real-time (`0-second` positive cache TTL).** Single-use PIN and serial authentication responses must **never** be served from a positive cache, because the second scan of the same one-time code must hit the authoritative ledger to detect replay (`already_verified`)!
- **Failure & Unavailable-Source Behaviour:** Unconfigured partner API, timeout, or unknown MAS provider returns `unavailable` or `provider_unknown` + manual packaging instruction fallback (`authenticationNotice`). Never invalidates independent regulatory or safety findings.
- **Provenance Requirements:** Authenticating provider ID, authenticating entity name, verification mode (`live_authorized_api` vs `manual_sms_guidance`), timestamp, scan-state (`first_verification` vs `already_verified`), and strict `[PROTECTED_PIN]` redaction across all logs, caches, and database tables.

---

### Family E: Safety Intelligence (`safety_intelligence`)

- **Core Question Answered:** *"Is there a known recall, regulatory safety alert, product withdrawal, prohibited-substance warning, or credible manufacturer safety advisory associated with this product, batch, model, or brand?"*
- **What It Can Establish:**
  - **Direct product/batch hazard (`Safety alert`):** That the scanned batch number, model/lot range, or exact affected pack name is subject to an active recall, falsified-batch alert, contamination withdrawal, or electrical/chemical hazard notice.
  - **Brand-level context (`Brand safety advisory`):** That another batch or counterfeit variant of the same genuine brand has been the subject of a recent public warning, prompting extra physical inspection without falsely condemning unaffected batches.
- **What It Cannot Establish:**
  - Absence of a safety alert (`No matching safety alert found`) **never** proves a product is safe, genuine, or free of defects—it proves only that no matching notice exists in the checked alert index as of `indexFreshnessDate`.
  - Presence of a recall notice does **not** automatically mean a product is counterfeit (legitimate manufacturers and regulators routinely recall authentic batches due to stability, contamination, labelling, or battery defects).
- **Permitted Source Types:**
  - Tier 1: `official_regulatory` and `official_certification` recall publications (NAFDAC Recalls & Alerts, FCCPC safety advisories, SON/NCC enforcement notices).
  - Tier 2: `manufacturer_supplied` official withdrawal/recall notices (clearly attributed as *"Manufacturer safety notice issued by [Brand Owner]"*, **requiring TrueLabel human reviewer co-sign** [`verifiedBy`, `verifiedAt`] before becoming production-eligible in Phase F per `PO-DEC-10` deferred safeguard).
  - *Prohibited:* Unverified social media rumours, WhatsApp chain messages, or unreviewed consumer complaints (`user_reported` complaints feed internal triage queues only, never public `Safety alert` banners).
- **Source Reliability:** Very High because production eligibility strictly requires structured batch/pack/model extraction, active lifecycle status (`active`, not `withdrawn`/`superseded`), and accountable human reviewer sign-off (`verifiedBy`, `verifiedAt`).
- **Freshness Requirements:**
  - **Standard window:** Alert index `lastCheckedAt <= 14 days` (`AGENTS.md` §8.4).
  - **Stale behaviour (`> 14 days`):** Existing verified active alerts still trigger `Safety alert` matches (recalls do not expire just because the feed check is stale!), AND the UI discloses a stale-alert-index notice advising when the alert index was last refreshed.
- **Failure & Unavailable-Source Behaviour (`PO-DEC-02` & `Safeguard A` — Three Explicit Safety Plane States):**
  1. **Confirmed active matching safety alert (`active_safety_alert`):** Provenance-verified active recall matches by exact batch/serial or product-wide scope -> suppresses positive primary hero badges (`Verified` / `Records match — pack not authenticated`) while preserving underlying `D1–D4` findings in *"What we checked"*.
  2. **Successfully checked source with no applicable alert found (`no_matching_alert_in_checked_index`):** Alert repository query succeeded -> discloses checked source and `lastCheckedAt` date (plus stale-index warning if `> 14 days`), without claiming physical safety.
  3. **Safety source unavailable or inconclusive (`safety_source_unavailable` / `safety_check_inconclusive`):** If the safety alert repository returns `source_unavailable`, `access_denied`, or an inconclusive check, TrueLabel **fails closed against unsupported safety claims**—meaning specifically: (a) **never** invent an active recall or display unsupported `DO NOT USE`; (b) **never** claim that no active recall exists; (c) **display an explicit `Safety check unavailable` state** on the result screen and in *"What we checked"*; and (d) **preserve the underlying `D1–D4` primary verification outcome as an independent state** (never mislabelling an item-authenticated pack as *"pack not authenticated"*, while warning the user right above the result that recall status could not be checked).
- **Provenance Requirements:** Enforced by `validateAlertProvenance`: `independently_verified_official` (or verified `manufacturer_safety_notice` classification), `isProductionEligible: true`, `isSyntheticFixture: false`, primary official HTTPS URL (both `officialSourceUrl` and `sourceUrl` validated, zero encoded path traversal or category-archive links), exact `matchedField` (`batch_number`, `serial_or_model_range`, `affected_pack_name`, or `brand_only`), `matchedValue`, `verifiedBy`, and `verifiedAt`.

---

## 4. Summary Comparison Across the Five Evidence Families

| Evidence Family | Primary Question | Permitted Top Sources | Max Cache / Freshness Window | Max Primary Outcome Without Family D (`PO-DEC-01`) | Can Alone Produce `Discrepancy detected`? |
|---|---|---|---|---|---|
| **A. Regulatory** | Does an active statutory license/certification exist? | `official_regulatory`, `official_certification` | `12h` Redis / `90d` DB freshness | **`Records match — pack not authenticated`** *(when paired with Family B & C; **never** `Verified`)* | **Yes** (expired/revoked license, or confirmed absent in `complete`/user-confirmed register) |
| **B. Product Identity** | Do product attributes match a known product record? | `official_regulatory`, `gs1_identifier_service`, `manufacturer_supplied` | `12–24h` Redis / `90–180d` DB | **`Records match — pack not authenticated`** *(when paired with applicable Family A & C; **never** `Verified`)* | **Yes** (NRN or GTIN belongs to a different product, maker, or medicine strength) |
| **C. Packaging & Label** | Is observed pack internally consistent & unexpired? | Deterministic validators + `ReferenceProduct` / `manufacturer_supplied` specs | Real-time scan / `180d` template review | Supports `Records match` or `Verified`; **never** standalone positive | **Yes** (invalid GTIN check digit, malformed NRN, or confirmed label contradiction; expired pack triggers top expiry warning) |
| **D. Authentication** | Does an authorised party recognise this specific unit/code? | `manufacturer_supplied`, `official_certification` (MAS / SON PAM), EPCIS APIs | **`0s` (Never cache positive one-time PINs)** | **Required for `Verified`** *(when combined with non-conflicting Family A, B, C)* | **Yes** (`negative_match`: invalid code or `already_verified` replay from authorised server) |
| **E. Safety Intelligence** | Is there a known recall or safety hazard? | `official_regulatory`, co-signed `manufacturer_supplied` notices | `1h` Redis / `14d` index freshness | Orthogonal independent plane — **confirmed active `Safety alert` suppresses positive hero badges (`PO-DEC-02`); `safety_source_unavailable` displays explicit `Safety check unavailable` notice while preserving `D1–D4` findings** | Orthogonal (`source_unavailable` never invents a recall and never implies *"no recall exists"*) |
