# Data Source Strategy & Access Assessment

> **Document Role:** Factual Inventory of Regulatory, Barcode/Identity, Manufacturer/Authentication, and Safety Data Sources + Integration Decision Framework  
> **Empirical Baseline:** Incorporates `docs/research/NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md` (15 Dec 2026) and statutory portal audits  
> **Cross-References:** [`EVIDENCE_TAXONOMY.md`](./EVIDENCE_TAXONOMY.md) · [`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md) · [`OPEN_DECISIONS_AND_RISKS.md`](./OPEN_DECISIONS_AND_RISKS.md)

---

## 1. Strategic Posture: Multi-Source Resilience Without Unsanctioned Scraping

**[Approved Direction]** TrueLabel's data strategy is governed by four operational realities in Nigeria:
1. **No single public API covers Nigerian retail goods:** NAFDAC, SON, and NCC do not publish self-serve, unauthenticated developer REST APIs with public terms permitting commercial app querying.
2. **Public web visibility != automated scraping permission:** Even where web widgets return JSON (such as NAFDAC Greenbook's DataTables endpoint or iRIMS's `/api/publicaccess/` widget), automated per-scan scraping violates `AGENTS.md` §8.1, exposes consumers to multi-second timeouts and WAF blocks, and breaks silently when portal markup changes.
3. **Local indexed mirrors beat synchronous external calls:** Nigeria's entire active medicine catalogue (`9,219` Greenbook entries) plus `100,000+` packaged food, water, cosmetic, and certified industrial records fit comfortably inside `< 250 MB` of Neon PostgreSQL with `< 50 ms` indexed reads.
4. **Multiple lawful evidence channels exist right now — with strict readiness honesty (`Safeguard B`):** TrueLabel separates sources that are **(1) Implemented and usable**, **(2) Available through an external consumer handoff**, **(3) Requires permission or commercial agreement**, **(4) Research and validation required**, and **(5) Planned but not implemented**. Public websites do **not** grant unrestricted API or bulk-harvesting rights, `NAFDAC_LIVE_LOOKUP = false` remains strictly enforced, and no NAFDAC, GS1, or SON API integration may be described as operational while proposed or under investigation.

---

## 1.1 Master Source Readiness Classification Table (`Safeguard B`)

| Source / Integration | Owner | Readiness Classification (`1–5`) | Factual Current Status (`16 Dec 2026`) |
|---|---|---|---|
| **Local Statutory DB & Alert Repository (`StatutoryRegistryProvider`)** | TrueLabel (Neon PostgreSQL) | **`1. Implemented and usable`** *(code)* / **`5. Planned`** *(150–250 audited pilot seed rows, `PO-DEC-07`)* | Provenance-gated repository works today; `prisma/seed.ts` currently has `0` `isProductionEligible: true` rows. |
| **Local GS1 AI & Modulo-10 GTIN Parser (`Gs1TraceabilityProvider`)** | TrueLabel (In-process TypeScript) | **`1. Implemented and usable`** | Parses GS1 AIs (`01`/`10`/`17`/`21`) & check digits locally (`structure_valid` only; zero remote GS1 call). |
| **NAFDAC Greenbook Browser Handoff (`OfficialCheckCard`)** | NAFDAC (`greenbook.nafdac.gov.ng`) | **`2. Available through an external consumer handoff`** | Verified `2026-12-15` for `medicine` (`user_entered_official` tier). |
| **NAFDAC NAPAMS Browser Handoff (`OfficialCheckCard`)** | NAFDAC (`registration.nafdac.gov.ng`) | **`2. Available through an external consumer handoff`** *(for `food`; `beverage` prefix check & non-pilot categories in `4`)* | Verified `2026-12-15` via `A1-7128` for `food`. `cosmetic`, `toothpaste`, `herbal`, `device`, `household` unconfirmed (`4. Research and validation required`). |
| **NAFDAC MAS Consumer SMS Guidance** | 5 NAFDAC-listed MAS Vendors | **`2. Available through an external consumer handoff`** | Detects printed MAS vendor/shortcode (`38351`, `38353`, `38120`, `20966`, `1393`) and shows manual consumer SMS guidance. |
| **NAFDAC Greenbook / NAPAMS / iRIMS Automated Sync or API** | NAFDAC | **`3. Requires permission or commercial agreement`** | **Not available today.** Locked behind `NAFDAC_LIVE_LOOKUP = false` pending written NAFDAC authorization. |
| **GS1 Nigeria / `Verified by GS1` & `Scan2Verify` APIs** | GS1 Nigeria / GS1 Global | **`3. Requires permission or commercial agreement`** | **Not available today.** Exploratory future enquiry only (`PO-DEC-08`); no assumed API entitlement, no authorized spend or contact yet. |
| **Bilateral MAS Vendor Live PIN APIs** | Sproxil, mPedigree, PharmaSecure, Savanté, Kezzler | **`3. Requires permission or commercial agreement`** | **Not available today.** Requires bilateral commercial contracts (deferred to Phase F). |
| **SON `MANCAP` / `PAM` & NCC `Type Approval` Portals** | SON (`son.gov.ng`), NCC (`ncc.gov.ng`) | **`4. Research and validation required`** *(handoff)* / **`3. Requires permission`** *(API)* | No public APIs exist. Consumer web/USSD channels are **not** yet verified first-hand on Nigerian mobile networks and are excluded from UI until validated. |
| **FCCPC & Co-Signed Brand Safety Notices** | FCCPC (`fccpc.gov.ng`), Enrolled Brands | **`4. Research and validation required`** *(URL slug rules)* / **`5. Planned`** *(schema extension)* | Requires URL structure audit and additive `Alert.authority` field before ingestion. |
| **TrueLabel Business Enrolled Catalogues & Serial Gateways** | Participating Manufacturers / Distributors | **`5. Planned but not implemented`** | `ManufacturerVerificationAdapter` scaffolded; KYB onboarding & serial ledger deferred to Phase F. |

---

## 2. Source Group 1: Regulatory & Certification Sources

### 2.1 NAFDAC NAPAMS (`registration.nafdac.gov.ng`)
1. **Owner:** National Agency for Food and Drug Administration and Control (NAFDAC).
2. **Source Type:** `official_regulatory` (`Family A: Regulatory`, `Family B: Product Identity`).
3. **Relevant Categories:** `food`, `beverage`, `water` (**[Verified Fact]** confirmed `2026-12-15` via `A1-7128` *McVitie's Digestives*); potentially `cosmetic`, `toothpaste`, and NAFDAC-regulated `household` biocides (**[Unresolved / Requires Confirmation]** via manual owner lookup).
4. **Information Provided:** `Product Name`, `Product Category`, `Product Source` (Nigerian vs Imported), `Manufacturer`, `Date Approved`, `Expiry Date` (5-year registration license validity), `NAFDAC No.`, and `Active Ingredient` (food composition percentages).
5. **What It Can Establish:** Existence, legal status/expiry, and registered product/manufacturer identity for non-drug NAFDAC registration numbers. Cannot prove physical pack contents are genuine.
6. **Public Access Availability:** **[Verified Fact]** Free public browser search form at `https://registration.nafdac.gov.ng/Home#verify` -> `/Home/VerifyProduct` (number-only lookup; no public bulk download).
7. **API Availability:** **[Verified Fact]** No public developer API documentation exists. Underlying wire protocol of `/Home/VerifyProduct` is unprobed under `DR-001`.
8. **Licence / Partnership Requirements:** Formal written institutional permission or data-sharing MoU via **`napamssupport@nafdac.gov.ng`** / NAFDAC R&R & ICT Directorates.
9. **Data Reuse & Automated Retrieval Restrictions:** Automated querying/scraping is prohibited in TrueLabel (`NAFDAC_LIVE_LOOKUP = false`) without written NAFDAC authorization.
10. **Refresh & Freshness Constraints:** `90-day` record freshness window; 5-year statutory registration cycle (`Date Approved` -> `Expiry Date`).
11. **Integration Feasibility:** **Immediate** via consumer-initiated browser handoff (`OfficialCheckCard`, already shipped) + manual auditor curation of top Nigerian staple SKUs; **Medium-term** via authorized periodic sync/export once NAFDAC replies.
12. **Recommended Integration Approach:** Keep `OfficialCheckCard` handoff active; expand human-audited Neon `RegistryRecord` seed for high-volume staples; submit formal read-only sync/API request to `napamssupport@nafdac.gov.ng`.
13. **Fallback When Unavailable:** `OfficialCheckCard` copy-and-open handoff (`user_entered_official` tier); if user cannot open NAPAMS, return `Unable to verify`.

### 2.2 NAFDAC Greenbook (`greenbook.nafdac.gov.ng`)
1. **Owner:** NAFDAC.
2. **Source Type:** `official_regulatory` (`Family A: Regulatory`, `Family B: Product Identity`).
3. **Relevant Categories:** `medicine` (human pharmaceuticals, biologics/vaccines), `device` (medical devices), `herbal` (herbals/nutraceuticals), and select NAFDAC-registered disinfectants (`9,219` entries observed `2026-12-15` — **[Verified Fact]**). Does **not** cover `food`, `beverage`, or `water`.
4. **Information Provided:** `Product Name`, `Active Ingredients`, `Product Category`, `NRN`, `Form`, `ROA`, `Strengths`, `Applicant Name` (Nigerian MAH — distinct from foreign physical manufacturer), `Approval Date`, `Status` (`Active`, `Ongoing Renewal`, etc.).
5. **What It Can Establish:** Whether a medicine NRN or drug name is registered in Nigeria, its exact clinical strength/form/active ingredients, its Nigerian `Applicant`, and whether its license is `Active` or in `Ongoing Renewal`. Cannot authenticate an individual blister/carton.
6. **Public Access Availability:** **[Verified Fact]** Free public web search by NRN, product name, active ingredient, or applicant (`https://greenbook.nafdac.gov.ng/`) and official mobile app; no bulk download button.
7. **API Availability:** **[Verified Fact]** No documented partner REST API. Website uses an unauthenticated jQuery DataTables JSON endpoint, which is an internal web-table contract (`© NAFDAC 2025. All rights reserved.`), not an authorized developer API.
8. **Licence / Partnership Requirements:** Written authorization from NAFDAC Drug R&R / ICT Directorate (`nafdac@nafdac.gov.ng`) required before enabling automated scheduled mirroring.
9. **Data Reuse & Automated Retrieval Restrictions:** Locked behind `NAFDAC_LIVE_LOOKUP = false` (`DR-001`). Do not scrape per scan.
10. **Refresh & Freshness Constraints:** `90-day` freshness window; `Ongoing Renewal` status must never be auto-expired based on initial 5-year approval date.
11. **Integration Feasibility:** **High** technically (`NafdacGreenbookProvider` parser and mapper already exist in `src/domain/providers/nafdac-greenbook-provider.ts`), gated solely on written NAFDAC permission for periodic local sync.
12. **Recommended Integration Approach:** Request written permission from NAFDAC to run a low-rate weekly/daily off-peak sync of the `9,219` rows into Neon `RegistryRecord`; meanwhile serve human-audited essential medicines + `OfficialCheckCard` Greenbook handoff.
13. **Fallback When Unavailable:** `OfficialCheckCard` Greenbook handoff + MAS scratch-code instructions (if MAS panel is present on pack).

### 2.3 NAFDAC Services / iRIMS (`services.nafdac.gov.ng`)
1. **Owner:** NAFDAC.
2. **Source Type:** `official_regulatory` (`Family A: Regulatory`).
3. **Relevant Categories:** Cross-category NAFDAC registration numbers (uneven legacy coverage).
4. **Information Provided:** `registration_no`, `brand_name`, `common_name`, `dosage_form`, `holder` (`Applicant`), and validity `status` (`registration_date` and `expiry_date` frequently `null`; no ingredients or strength — **[Verified Fact]**).
5. **What It Can Establish:** Basic NRN holder and status where populated; insufficient alone for medicine strength verification.
6. **Public Access Availability:** Public single-number widget on `https://services.nafdac.gov.ng/`; account portal gated by login + Google reCAPTCHA.
7. **API Availability:** Portal mentions developer API capabilities, but documentation and credentials require institutional onboarding (`irims.support@nafdac.gov.ng`); public widget uses `/api/publicaccess/verifyProductRegistration`.
8. **Licence / Partnership Requirements:** Institutional API agreement and credentials from `irims.support@nafdac.gov.ng`.
9. **Data Reuse & Automated Retrieval Restrictions:** Locked behind `NAFDAC_LIVE_LOOKUP = false`; CAPTCHA-gated areas must never be bypassed.
10. **Refresh & Freshness Constraints:** `90-day` window when cached/synced.
11. **Integration Feasibility:** **Low–Medium** (secondary to Greenbook and NAPAMS because it lacks name search, ingredients, strength, and reliable expiry dates).
12. **Recommended Integration Approach:** Keep `NafdacIRIMSAdapter` dormant unless NAFDAC ICT directs partner API traffic through an official authenticated iRIMS gateway.
13. **Fallback When Unavailable:** Local Neon `RegistryRecord` + category-specific NAPAMS/Greenbook handoff.

### 2.4 Standards Organisation of Nigeria (SON) — MANCAP, SONCAP & PAM (`son.gov.ng`, `mancap.son.gov.ng`)
1. **Owner:** Standards Organisation of Nigeria (SON).
2. **Source Type:** `official_certification` (`Family A: Regulatory/Certification`; `PAM` sticker bridges into `Family D: Authentication`).
3. **Relevant Categories:** `electronics` (cables, sockets, bulbs, appliances), `household` (detergents, chemical/industrial products), `other`, and local `food`/`beverage` carrying `MANCAP` logos.
4. **Information Provided:**
   - **MANCAP** (locally manufactured goods): Certificate/Logo ID, manufacturer name, product sector, Nigerian Industrial Standard (NIS) compliance status (`mancap.son.gov.ng`).
   - **SONCAP** (imported regulated goods): Pre-shipment conformity status (primarily B2B customs/importer scope).
   - **PAM (Product Authentication Mark):** Retail QR + alphanumeric conformity mark verified via SON's official consumer channels *(exact USSD/SMS/app mechanics classified as `4. Research and validation required` — must not be surfaced in consumer UI until manually tested first-hand on Nigerian carriers)*.
5. **What It Can Establish:** `MANCAP` establishes that a local manufacturer's product line holds SON conformity certification; `PAM` establishes item-level conformity mark status when verified through SON's official channel.
6. **Public Access Availability:** `mancap.son.gov.ng` hosts a web verification form (**Readiness: `4. Research and validation required`** — requires manual owner browser verification before listing in `officialSources.ts`).
7. **API Availability:** **[Verified Fact]** No open public REST/SOAP developer API is published on `son.gov.ng` or `mancap.son.gov.ng` (**Readiness: `3. Requires permission or commercial agreement`**).
8. **Licence / Partnership Requirements:** Case-by-case institutional ICT agreement with SON (`mancap2@son.gov.ng`).
9. **Data Reuse & Automated Retrieval Restrictions:** Zero automated scraping; exclude all live calls.
10. **Refresh & Freshness Constraints:** `90-day` freshness for curated MANCAP records; real-time (`0s` cache) if a SON PAM API is ever authorized.
11. **Integration Feasibility:** **Post-pilot (Wave 3)** via OCR recognition of printed `MANCAP` / `PAM` marks + human-verified consumer handoff (only after Phase C browser/carrier validation); **Long-term** for direct API.
12. **Recommended Integration Approach:** Keep excluded from initial pilot (`PO-DEC-03`); validate consumer web/USSD steps manually before adding to `officialSources.ts`.
13. **Fallback When Unavailable:** Return `source_unavailable` / `not_configured` -> evaluate available identity/recall checks and return `Unable to verify` without negative accusation.

### 2.5 Nigerian Communications Commission (NCC) — Type Approval (`ncc.gov.ng`)
1. **Owner:** Nigerian Communications Commission (NCC).
2. **Source Type:** `official_regulatory` (`Family A: Regulatory`, `Family B: Product Identity`).
3. **Relevant Categories:** `electronics` (Wave 3) — specifically telecommunications, cellular, Wi-Fi, Bluetooth, and IoT radio equipment. *`Not applicable` to passive electrical goods like extension cables or non-smart appliances.*
4. **Information Provided:** Brand/Equipment Make, Model Number, Equipment Type, Approval Holder, and NCC Type Approval Status *(consumer IMEI verification channels classified as `4. Research and validation required` until tested first-hand)*.
5. **What It Can Establish:** Whether a specific wireless/telecom device *model* is legally Type Approved for Nigerian telecom networks. Does **not** prove an unserialized accessory box isn't a clone copying an approved model number.
6. **Public Access Availability:** **[Verified Fact]** NCC publishes a public searchable Type Approved Equipment List on `ncc.gov.ng` and consumer device/IMEI check channels.
7. **API Availability:** No documented public developer REST API confirmed (**[Unresolved / Requires Confirmation]** whether NCC offers downloadable CSV/PDF snapshots or institutional read access).
8. **Licence / Partnership Requirements:** Confirm public-data reuse terms or institutional query permission with NCC Technical Standards & Network Integrity department before automated syncing.
9. **Data Reuse & Automated Retrieval Restrictions:** Zero automated scraping without legal/terms review.
10. **Refresh & Freshness Constraints:** `90-day` freshness window (type approvals are long-lived per hardware model).
11. **Integration Feasibility:** **Medium–High** for Wave 3 (`electronics` telecom subset) via curated/permitted model lookup or verified browser/USSD handoff.
12. **Recommended Integration Approach:** Activate only when `electronics` subtype is radio/telecom-capable; cross-match extracted `brand + modelNumber`; provide verified NCC portal/USSD handoff on miss.
13. **Fallback When Unavailable:** Rely on OEM/brand catalogue + GTIN + safety recall check; return `Unable to verify` if model authenticity remains unconfirmed.

---

## 3. Source Group 2: Product Identity & Barcode Sources

### 3.1 Local Deterministic GS1 Barcode & DataMatrix Parser (`Gs1TraceabilityProvider`)
1. **Owner:** TrueLabel internal domain library (`src/domain/providers/gs1-traceability-provider.ts`), implementing open GS1 General Specifications.
2. **Source Type:** Deterministic structural validator (`Family C: Packaging & Label`, feeds `Family B`).
3. **Relevant Categories:** All 8 categories whenever a 1D EAN/UPC or 2D GS1 DataMatrix is present.
4. **Information Provided:** GTIN-8/12/13/14 Modulo-10 check-digit validity, normalized 14-digit GTIN, and parsed GS1 Application Identifiers (`01` GTIN, `10` Batch/Lot, `17` Expiry `YYMMDD`, `21` Serial).
5. **What It Can Establish:** Mathematical validity of the barcode check digit and consistency between encoded DataMatrix expiry/batch and human-readable printed text (`structure_valid`). **Cannot** prove the GTIN is registered to the brand or that the item is authentic (`Phase A` overclaiming fix preserved).
6. **Public Access / API / Licence:** **100% local in-process TypeScript** — zero external dependency, zero licence needed, available today (**[Verified Fact]**).
7. **Recommended Integration Approach:** Retain as universal `< 1 ms` pre-check on every barcode scan.

### 3.2 GS1 Nigeria / Verified by GS1 / National Product Catalog (`gs1ng.org`, `gs1.org`)
1. **Owner:** GS1 Nigeria / GS1 Global Registry Platform.
2. **Source Type:** `gs1_identifier_service` (`Family B: Product Identity`; `Scan2Verify` EPCIS serialization bridges into `Family D: Authentication`).
3. **Relevant Categories:** All barcoded retail goods (`food`, `beverage`, `water`, `medicine`, `herbal`, `device`, `cosmetic`, `toothpaste`, `electronics`, `household`, `other`).
4. **Information Provided:**
   - **Verified by GS1:** GTIN registration status, Licensee Company Name (brand owner), Brand Name, Product Description, Net Content, GPC Category, Country of Sale.
   - **GS1 Nigeria `Scan2Verify` (Medicines/Pharmaceuticals):** EPCIS serialized pack traceability (`AI 01 + AI 21`) for participating manufacturers.
5. **What It Can Establish:** Whether a printed GTIN is legitimately licensed to the company printed on the package (catching counterfeits that invent random barcodes or steal a barcode registered to a completely different company/product!). **Cannot** prove physical contents are genuine if a counterfeiter copied the real product's genuine GTIN.
6. **Public Access Availability:** **[Verified Fact]** Public web lookup (`Verified by GS1`) is capped at ~30 manual queries/day and prohibits automated scraping.
7. **API Availability:** **[Verified Fact]** Enterprise REST API and batch lookup exist via the GS1 Registry Platform, gated behind active GS1 Nigeria corporate membership.
8. **Licence / Membership Requirements:** Active GS1 Nigeria corporate membership (requires CAC certificate, TIN, application form, and annual membership/API tier fee via `enquiries@gs1ng.org` — **[Verified Fact]**).
9. **Data Reuse & Automated Retrieval Restrictions:** Public web tool cannot be scraped; API responses subject to GS1 member data-recipient terms.
10. **Refresh & Freshness Constraints:** `24h` Redis read-through cache / `<= 90d` DB staleness window for positive GTIN-to-company attributes.
11. **Integration Feasibility & Readiness (`PO-DEC-08` — `3. Requires permission or commercial agreement`):** **Unvalidated commercial & licensing terms.** It is **not** yet confirmed whether GS1 Nigeria membership permits a public consumer verification app to query arbitrary third-party GTINs, what per-query fees/quotas apply, or how completely Nigerian local manufacturers populate `Verified by GS1` attributes.
12. **Recommended Integration Approach (`PO-DEC-08` — Pending Future Enquiry Only):** Document as an exploratory future enquiry (`enquiries@gs1ng.org`) requiring Product Owner authorization before any external contact or spend commitment. **Never assume GS1 API entitlement**; all pilot and Wave 1–3 designs must function cleanly without live GS1 API access.
13. **Fallback When Unavailable:** Return `not_configured` / `source_unavailable` on remote GTIN ownership while preserving local `structure_valid` Modulo-10 check-digit validation (`1. Implemented and usable`).

---

## 4. Source Group 3: Manufacturer, Distributor & MAS Authentication Sources

### 4.1 NAFDAC Mobile Authentication Service (MAS) Vendors
1. **Owner:** Five NAFDAC-approved commercial serialization providers (**[Verified Fact]** in `src/domain/providers/mas-authentication-provider.ts`):
   - **PharmaSecure** (`38351`), **Sproxil** (`38353`), **Savanté** (`38120`), **UBQ-t / Kezzler** (`20966`), **mPedigree** (`1393`).
2. **Source Type:** `official_certification` (`Family D: Authentication` — single canonical classification per `EVIDENCE_TAXONOMY.md` §2).
3. **Relevant Categories:** Participating `medicine` products (antimalarials, antibiotics, select high-risk drugs carrying a scratch-off panel). *Not all medicines participate; non-drug categories do not use NAFDAC MAS.*
4. **Information Provided:** One-time hidden scratch PIN validation (`first scan valid`, `invalid PIN`, or `PIN already used`).
5. **What It Can Establish:** Strongest item-level physical pack authentication when verified directly by the issuing MAS provider.
6. **Public Access Availability:** Free consumer SMS to the specific provider shortcode printed on the scratch panel.
7. **API Availability:** **[Verified Fact]** No unified public NAFDAC MAS API exists; each vendor operates proprietary enterprise verification infrastructure requiring bilateral commercial API contracts.
8. **Licence / Partnership Requirements:** Direct bilateral partner agreements with Sproxil, mPedigree, PharmaSecure, Savanté, and/or Kezzler.
9. **Data Reuse & Automated Retrieval Restrictions:** Scratch PINs are single-use secrets: TrueLabel **must never** submit a user's scratch PIN to an unconfigured endpoint, log it, or store it (`C-01` & `C-02` Phase A invariants).
10. **Refresh & Freshness Constraints:** Real-time (`0s` cache) if API-integrated.
11. **Integration Feasibility:** **Available today** as accurate **manual consumer SMS guidance** (`authenticationNotice` when packaging text identifies the MAS vendor, or explicit `provider_unknown` fallback); **Long-term (Phase F)** for direct vendor API partnership.
12. **Recommended Integration Approach:** Retain strict non-guessing MAS detection + consumer SMS guidance; pursue Sproxil and mPedigree bilateral APIs in Phase F only if scan volume justifies commercial integration.
13. **Fallback When Unavailable:** Consumer sends the PIN directly via SMS to the shortcode printed on their pack.

### 4.2 Manufacturer & Authorised Distributor Enrolment (**TrueLabel Business**)
1. **Owner:** Verified Nigerian manufacturers, Marketing Authorization Holders, and authorised importers/distributors (`BUSINESS_PLATFORM_STRATEGY.md`).
2. **Source Type:** `manufacturer_supplied` and `authorised_distributor` (`Family B: Product Identity`, `Family C: Packaging & Label`, `Family D: Authentication`).
3. **Relevant Categories:** All 8 categories—especially transformative for **Electronics, Household, Beauty & Personal Care, Beverages, and Packaged Food** where public item-level authentication registries do not exist.
4. **Information Provided:** Authoritative SKU master catalogue (GTINs, official product names, pack sizes, expected label artwork/checklists, active regulatory certificate numbers, valid batch format patterns) + optional webhook/API or enrolled serial/QR ledger (`ManufacturerVerificationAdapter` already scaffolded in `src/domain/providers/manufacturer-verification-provider.ts`).
5. **What It Can Establish:** That the brand owner recognizes the exact SKU specification, batch format, and (where serialized one-time codes are enrolled) the specific physical unit (`authenticated` vs `already_verified`). **Cannot** self-certify government regulatory status (`official_regulatory` claims submitted by a brand remain unverified until cross-checked by TrueLabel reviewers/registries).
6. **Public Access / API / Licence:** First-party TrueLabel Business portal + signed partner webhook contract (`HTTPS`, HMAC/Bearer auth).
7. **Recommended Integration Approach:** Build lightweight KYB-verified brand enrolment in Phase F (`BUSINESS_PLATFORM_STRATEGY.md`), feeding the unified `EvidenceItem` repository with explicit `manufacturer_supplied` attribution.
8. **Fallback When Unavailable:** Rely on regulatory, GS1, label-consistency, and safety alert evidence families.

---

## 5. Source Group 4: Safety Intelligence Sources

### 5.1 NAFDAC Public Recalls & Safety Alerts (`nafdac.gov.ng`)
1. **Owner:** NAFDAC Pharmacovigilance & Post-Market Surveillance Directorate.
2. **Source Type:** `official_regulatory` (`Family E: Safety Intelligence`).
3. **Relevant Categories:** `medicine`, `food`, `beverage`, `water`, `cosmetic`, `toothpaste`, `herbal`, `device`, and NAFDAC-regulated `household` chemicals.
4. **Information Provided:** Public Alert Number, Title, Issue Date, Affected Product/Pack Names, Affected Batch/Lot Numbers, Manufacturer/Origin details, Hazard reason (falsified, contaminated, substandard, unregistered withdrawal), and canonical notice URL (`~403` historical alerts on `nafdac.gov.ng` — **[Verified Fact]**).
5. **What It Can Establish:** Active regulatory warning or recall on a matching batch or affected pack name (`Safety alert`), or brand-level context (`Brand safety advisory`).
6. **Public Access / API Availability:** Public WordPress pages (`https://nafdac.gov.ng/category/recalls-and-alerts/`) and WP JSON envelope (`/wp-json/wp/v2/posts?categories=29`), with unstructured HTML prose inside post bodies.
7. **Data Reuse & Automated Retrieval Restrictions:** Locked behind `NAFDAC_LIVE_LOOKUP = false` until written confirmation; more importantly, raw HTML prose **must never** trigger automated consumer recall alarms without human curator verification of exact batch numbers (`validateAlertProvenance`).
8. **Refresh & Freshness Constraints:** Target `< 24–48h` curator SLA for new public alerts; `14-day` index freshness threshold (`stale-alert-index` disclosure if `lastCheckedAt > 14 days`).
9. **Recommended Integration Approach:** Curated human-verified ingestion workflow (manual curator monitoring today; authorized low-frequency RSS/WP staging queue -> human batch extraction & sign-off -> Neon `Alert` table once permitted).
10. **Fallback When Unavailable (`PO-DEC-02` & `Safeguard A`):** If the Neon `Alert` query fails (`source_unavailable` / `access_denied`), TrueLabel **must not** invent a recall, **must not** show `DO NOT USE`, and **must not** claim that no active recall exists. It renders an explicit **`Safety check unavailable`** notice in the independent Safety Plane while preserving any independently obtained `D1–D4` primary verification findings (noting that in a full Neon database outage where local `D1` `RegistryRecord` lookup also fails, the primary outcome resolves to `Unable to verify` alongside `Safety check unavailable`), and offers a verified link to `nafdac.gov.ng` recalls once `lastVerifiedOn` is confirmed in `officialSources.ts`.

### 5.2 FCCPC, SON & Verified Manufacturer Safety Notices
1. **Owner:** Federal Competition and Consumer Protection Commission (`fccpc.gov.ng`), SON (`son.gov.ng`), and verified brand owners.
2. **Source Type:** `official_regulatory` (FCCPC/SON) and `manufacturer_supplied` (brand withdrawals).
3. **Relevant Categories:** `electronics` (battery/charger fire recalls, unsafe cables/appliances), `household`, `cosmetic`, `food`, `other`.
4. **Information Provided:** Recalled model numbers, serial/lot ranges, hazard description, consumer remedy/return instructions, and official publication URL.
5. **Access & Integration Approach:** Human-curated ingestion into the unified safety alert store with mandatory domain allowlist validation (`fccpc.gov.ng`, `son.gov.ng`, or verified brand domain for `manufacturer_supplied` notices), explicit source attribution (*"Official FCCPC Safety Advisory"* vs *"Manufacturer Recall Notice by [Brand]"*), and accountable `verifiedBy` reviewer sign-off.

---

## 6. Explicit Five-Path Source Decision Framework

Whenever a new candidate data source is evaluated in Phase C or beyond, engineering and product leadership must classify it through this deterministic gate before writing a line of adapter code:

```mermaid
flowchart TD
    S["Candidate Data Source"] --> Q1{"1. Lawful automated API or written sync permission established?"}
    Q1 -- "Yes" --> Q2{"First-party statutory/GS1 source OR commercial brand source?"}
    Q2 -- "Statutory / Cert / GS1" --> P1["PATH 1: Integrate Directly (Scheduled Local Mirror or Audited API)"]
    Q2 -- "Brand / Distributor" --> P4["PATH 4: Accept Manufacturer-Supplied Records (KYB + Commercial Firewall)"]

    Q1 -- "No / Not Yet" --> Q3{"2. High-value official/GS1 source offers institutional onboarding?"}
    Q3 -- "Yes" --> P2["PATH 2: Request Partnership / Membership (Keep Live Flag = FALSE meanwhile)"]

    Q1 -- "No" --> Q4{"3. Free, stable public HTTPS lookup page verified by human in browser?"}
    Q4 -- "Yes" --> P3["PATH 3: Permitted Consumer-Initiated Handoff (officialSources.ts + user_entered_official)"]
    Q4 -- "No (CAPTCHAs, unclear rights, third-party scraper, or unverified blog)" --> P5["PATH 5: EXCLUDE SOURCE Until Access Rights & Reliability Are Established"]
```

| Decision Path | Mandatory Conditions Required | Concrete Sources Assigned Today |
|---|---|---|
| **1. Integrate Directly** | Documented API or written data-sync permission; HTTPS + SSRF host allowlist; Zod schema; provenance & freshness tracking. | Local Neon audited `RegistryRecord` & `Alert`; Local deterministic GS1 AI / Modulo-10 parser (`Gs1TraceabilityProvider`). |
| **2. Request a Partnership / Licence** | Authoritative owner identified; clear consumer value; adapter kept behind disabled flag until written permission/contract is logged in `DECISION_REGISTER.md` (*zero external contact or spend authorized in Phase B*). | • **NAFDAC Greenbook** (`9,219`-row scheduled drug sync enquiry).<br>• **NAFDAC NAPAMS** (`napamssupport@nafdac.gov.ng` enquiry).<br>• **GS1 Nigeria** (`Verified by GS1` commercial/membership enquiry only per `PO-DEC-08`; zero assumed API entitlement).<br>• **SON** (`mancap2@son.gov.ng`) & MAS vendors (Phase F). |
| **3. Use Permitted Consumer-Initiated Handoff** | Official statutory HTTPS portal; manually tested by owner within last `90 days` (`lastVerifiedOn` ISO date in `officialSources.ts`); copy-and-open (`rel="noopener noreferrer"`), zero scraping/iframing; results tagged `user_entered_official`. | NAFDAC **Greenbook** (`medicine` verified `2026-12-15`); NAFDAC **NAPAMS** (`food` verified `2026-12-15`; `beverage` prefix check prior to pilot); consumer SMS to printed **MAS** shortcodes; candidate **NCC Type Approval** & **SON MANCAP** links *only after* Phase C manual validation. |
| **4. Accept Manufacturer-Supplied Records** | Verified brand-owner / authorised distributor identity (KYB); labelled `manufacturer_supplied` / `authorised_distributor`; cannot overwrite or suppress `official_regulatory` or `safety_intelligence` records. | Future **TrueLabel Business** enrolled catalogues & `ManufacturerVerificationAdapter` serialized pack endpoints (Phase F). |
| **5. Exclude Until Access Rights Established** | Any third-party aggregator/scraper site, undocumented private API requiring auth bypass/CAPTCHA solving, unverified crowd blog, or official portal whose terms prohibit automated access and lacks a usable consumer web form. | Third-party scraped drug/barcode blogs; live unpermitted calls to Greenbook DataTables, iRIMS `/publicaccess/`, NAPAMS `/Home/VerifyProduct`, or SON/NCC forms. |
