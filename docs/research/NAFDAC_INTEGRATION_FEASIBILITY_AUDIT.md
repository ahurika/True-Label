# TrueLabel: NAFDAC Official Data Integration Feasibility Audit

**Date:** 15 December 2026  
**Branch Audited:** `feat/consumer-verification-overhaul` (HEAD `b4e22e8`)  
**Audit Mode:** Strictly Read-Only Technical, Architectural, Legal & Regulatory Feasibility Investigation (`NAFDAC_LIVE_LOOKUP = false` preserved; zero outbound requests sent to `*.nafdac.gov.ng`).  
**Target Product Categories:** Packaged Food, Beverages, Bottled/Sachet Water, and Human Medicines.

---

## 1. Executive Summary

TrueLabel aims to eliminate consumer friction by automatically verifying printed packaging attributes (NAFDAC registration number, product name, manufacturer/applicant, active ingredients, dosage form, strength, batch, and expiry) inside TrueLabel without redirecting shoppers to external government portals.

Our code-level and regulatory audit establishes five core conclusions:

1. **No Open Public Partner REST API Exists Today:** None of NAFDAC’s portals—**NAPAMS** (`registration.nafdac.gov.ng`), **Greenbook** (`greenbook.nafdac.gov.ng`), **iRIMS Services** (`services.nafdac.gov.ng`), or **Recalls & Alerts** (`nafdac.gov.ng`)—publish an open, documented, SLA-backed public developer API or downloadable bulk database dump (CSV/SQL/JSON). Institutional API onboarding requires formal written authorization from NAFDAC’s ICT Directorate / Registration & Regulatory Affairs (R&R) Directorate (`napamssupport@nafdac.gov.ng`, `irims.support@nafdac.gov.ng`).
2. **Publicly Accessible Structured JSON Endpoints Exist on 3 of 4 Portals (But Are Undocumented Web Widget Endpoints, Not Licensed Partner APIs):**
   - **Greenbook (`greenbook.nafdac.gov.ng`)**: Exposes an unauthenticated server-side jQuery DataTables JSON endpoint (`9,219` registered drug/medical entries observed on 15 Dec 2026) returning rich medicine metadata (`NAFDAC`, `product_name`, `ingredient`, `form`, `route`, `strength`, `applicant`, `approval_date`, `status` including `Ongoing Renewal`).
   - **iRIMS (`services.nafdac.gov.ng`)**: Exposes an unauthenticated JSON lookup endpoint (`/api/publicaccess/verifyProductRegistration?registration_no=...`) for exact registration-number checks, though `registration_date` and `expiry_date` are frequently `null`.
   - **NAFDAC Recalls & Alerts (`nafdac.gov.ng`)**: Exposes WordPress REST JSON (`/wp-json/wp/v2/posts?categories=29`), returning ~403 unstructured HTML/prose recall bulletins that still require human or structured extraction of exact affected batch numbers before triggering deterministic alert verdicts.
   - **NAPAMS (`registration.nafdac.gov.ng/Home/VerifyProduct`)**: Confirmed via manual lookup of `A1-7128` (*McVitie's Digestives*) on 15 Dec 2026 to return rich packaged-food metadata (`Product Name`, `Product Category`, `Product Source`, `Manufacturer`, `Date Approved`, `Expiry Date` [5-year registration validity], `NAFDAC No.`, and `Active Ingredient` [food composition]). However, **TrueLabel currently has no NAPAMS adapter**, and its underlying HTTP wire mechanism (ASP.NET MVC form POST with anti-forgery token vs. JSON XHR) remains unverified pending authorized technical inspection.
3. **Critical Production Blockers Exist in Current Code Even If Live/Synced Data Were Enabled Tomorrow:**
   - **Zero production-eligible records in Neon seed (`prisma/seed.ts`)**: All seeded records are marked `unverified_record`, `historical_official_record`, or `synthetic_test_fixture` (`isProductionEligible: false`), causing `StatutoryRegistryProvider` to return `not_found` for 100% of production queries unless an authorized ingestion pipeline populates Neon.
   - **Domain allowlist gap (`src/domain/alert-provenance.ts:46-52`)**: `EXACT_APPROVED_NAFDAC_DOMAINS` lists `napams.nafdac.gov.ng` instead of the actual portal domain `registration.nafdac.gov.ng`, causing `validateRegistryRecordProvenance()` to reject all authentic NAPAMS URLs in `NODE_ENV=production`.
   - **Alert URL prefix blocker (`src/domain/alert-provenance.ts:77`)**: `APPROVED_NOTICE_PREFIXES` requires paths starting with `/safety-alerts/` or `/public-alerts/`, which rejects real root-slug WordPress alert URLs returned by `nafdac.gov.ng/wp-json/wp/v2/posts`.
   - **Identity mismatch bypass (`src/domain/identity-matching.ts:148` & `src/domain/verdict-engine.ts:519,913`)**: `isMaterialMismatch` is computed strictly as `!brandMatches || !manufacturerMatches` (ignoring `productNameMatches === false`). When a consumer or OCR provides `registrationNumber` + a conflicting `productName` without `brand` or `manufacturer`, `brandMatches` and `manufacturerMatches` default to `true`, bypassing Rule 2B and falsely awarding `registration_verified` (`Registered and matches`).
   - **Applicant vs. Manufacturer conflation (`src/domain/providers/nafdac-greenbook-provider.ts:176-177`)**: Greenbook returns the Nigerian Marketing Authorization Holder (`Applicant Name`, e.g., *Elbe Pharma Nigeria Limited* for `B4-0953`), whereas imported medicine packs often print the foreign manufacturing site under `"Manufactured by"`. Copying `applicantName` into `manufacturer` risks false `Number problem` mismatches on genuine imported medicines.
4. **Per-Scan Live Scraping Is Fragile and Legally Unsanctioned:** Relying on synchronous per-scan requests to undocumented government web endpoints risks latency spikes (>5s on mobile networks), IP blocks/WAF challenges, breaking HTML/DataTables changes, and violation of TrueLabel’s governance rule (`AGENTS.md` §8.1: *No Unsanctioned Scraping*).
5. **Recommended Architecture — Authorized Scheduled Registry Mirror + Evidence-Tiered Local Lookup (with Graceful Handoff Fallback):** TrueLabel should pursue written authorization from NAFDAC (`napamssupport@nafdac.gov.ng` and `irims.support@nafdac.gov.ng`) to run a **low-rate, off-peak scheduled synchronization worker** (or ingest official periodic exports/API feeds) into **Neon PostgreSQL**, backed by **Upstash Redis** hot-key caching. Consumer scans then resolve in `<50 ms` against TrueLabel’s own database with zero runtime dependency on NAFDAC portal uptime, falling back to the browser handoff (`OfficialCheckCard`) only for cache/index misses.

---

## 2. Existing Architecture Findings (Phase 1 Codebase Audit)

### 2.1 Files Inspected

- **Providers & Orchestration:**
  - `src/domain/providers/types.ts`
  - `src/domain/providers/verification-orchestrator.ts`
  - `src/domain/providers/statutory-registry-provider.ts`
  - `src/domain/providers/nafdac-greenbook-provider.ts`
  - `src/domain/providers/nafdac-irims-provider.ts`
  - `src/domain/providers/safety-alert-provider.ts`
  - `src/domain/providers/mas-authentication-provider.ts`
  - `src/domain/providers/gs1-traceability-provider.ts`
  - `src/domain/providers/manufacturer-verification-provider.ts`
- **Verdict, Provenance & Consistency Domain:**
  - `src/domain/types.ts`, `src/domain/verdict-types.ts`, `src/domain/reason-codes.ts`
  - `src/domain/verdict-engine.ts`
  - `src/domain/identity-matching.ts`, `src/domain/date-validation.ts`, `src/domain/official-check.ts`
  - `src/domain/registry-provenance.ts`, `src/domain/alert-provenance.ts`
  - `src/domain/verification/types.ts`, `src/domain/verification/consistency.ts`, `src/domain/verification/result-mapper.ts`
  - `src/data/officialSources.ts`
- **Database, Caching, Audit & API Routes:**
  - `prisma/schema.prisma`, `prisma/seed.ts`, `prisma/migrations/*`
  - `src/lib/db/repository.ts`, `src/lib/db/audit-repository.ts`
  - `src/lib/server/verification-cache.ts`, `src/lib/server/share-store.ts`
  - `src/app/api/verify/route.ts`, `src/app/api/lookup/route.ts`, `src/app/api/events/route.ts`, `src/app/api/shares/route.ts`
  - `.env.example`, `package.json`, `AGENTS.md`, `docs/PRD.md`, `docs/NAFDAC_HANDOFF_FIX.md`, `docs/website-verification-investigation.md`, `docs/product-governance/DECISION_REGISTER.md`

### 2.2 Inventory of What Is Already Implemented vs. Incomplete

| Component | Current Implementation Status | Key Gaps / Required Changes for Full Automation |
|---|---|---|
| **Kill-Switch (`NAFDAC_LIVE_LOOKUP`)** | Hardcoded `false as const` in `src/domain/providers/types.ts:15`. Enforced by unit and Playwright network-block tests. | Keep `false` until written NAFDAC authorization is obtained; replace with signed/authorized sync pipeline rather than unauthenticated per-scan scraping. |
| **`StatutoryRegistryProvider`** | Queries Neon `RegistryRecord` (`lookupByNumber` and `searchByName`), enforcing `validateRegistryRecordProvenance()` in `NODE_ENV=production`. | `lookupByNumber` uses case-insensitive `equals` on raw `registrationNumber` (`repository.ts:349`) instead of normalized NRN (`A1-7128` vs `A17128`), and `prisma/seed.ts` seeds **0** `isProductionEligible: true` rows. |
| **`NafdacGreenbookProvider`** | Implemented in `nafdac-greenbook-provider.ts` against Greenbook’s DataTables GET endpoint with Zod validation, 5s timeout, 20 req/min Upstash rate limit, and 12h/15m Redis caching. | Currently disabled via `NAFDAC_LIVE_LOOKUP`. Maps `applicant` into `manufacturer` (`line 177`), omits `ROA` from `VerifiedProductRecord`, and uses DataTables column indexes that can break silently if NAFDAC reorders table columns. |
| **`NafdacIRIMSAdapter`** | Implemented in `nafdac-irims-provider.ts` against `/api/publicaccess/verifyProductRegistration?registration_no=...` with Zod schema, caching, and rate limit. | Currently disabled. Supports NRN lookup only (no name search); `registration_date` and `expiry_date` are often `null`; category defaults to caller’s hint (`other`). |
| **NAPAMS Provider (`registration.nafdac.gov.ng`)** | **Not implemented.** `.env.example` lists placeholder `NAFDAC_NAPAMS_CLIENT_ID` / `SECRET`, and `officialSources.ts` links users manually to `Home#verify`. | Crucial missing link for **Food, Beverages, and Bottled Water** (which Greenbook does not cover). Requires authorized API or sync integration for NAPAMS `VerifyProduct` records. |
| **`NafdacSafetyAlertProvider`** | Queries Neon `PublicAlert` + optional WordPress REST `/wp-json/wp/v2/posts?categories=29`. Enforces exact batch (`batch_number`) or `affected_pack_name` for Alert verdicts. | Live WP feed disabled; WP `title`/`excerpt` rarely list structured batch arrays cleanly (batches often sit inside post body paragraphs or embedded PDFs), and WP post URLs fail `validateAlertProvenance()` in production due to `APPROVED_NOTICE_PREFIXES`. |
| **MAS & GS1 Providers** | `NafdacMasAuthenticationProvider` detects printed provider/shortcode for all 5 NAFDAC-listed MAS vendors and gives manual SMS instructions; `Gs1TraceabilityProvider` parses GS1 AIs (`01`, `10`, `17`, `21`) and validates Modulo-10 GTIN check digits locally (`structure_valid`). | Commercial partner credentials required for automated PIN or serialized GTIN verification; neither can authenticate physical packs without brand-owner/MAS contracts. |
| **Caching & Rate Limiting (`verification-cache.ts`)** | Production-grade SSRF guard (`assertSafeExternalUrl` with HTTPS-only, port 443, private-IP block, host allowlist, `redirect: 'error'`), Upstash Redis cache (`12h` positive, `15m` negative, `1h` alert), and sliding-window limiters. | Ready for reuse. Needs stale-while-revalidate metadata and cache-invalidation hooks if paired with scheduled database synchronization. |
| **Background Jobs / Cron** | **Not implemented.** No `vercel.json` crons, queue workers, or sync state tables exist. | Scheduled registry/alert synchronization and 30-day expired record cleanup require authenticated cron/worker endpoints and sync-run audit tables. |
| **Legacy `/api/lookup` Route** | `GET /api/lookup` (`src/app/api/lookup/route.ts`) bypasses `VerificationOrchestrator` and calls `findRegistryRecord` directly, returning HTTP 500 on unhandled errors (`line 61`). | Should either delegate to `VerificationOrchestrator` (fail-closed) or be deprecated in favor of `POST /api/verify`. |

---

## 3. Official Source Investigation (Phase 2)

> **Epistemic Discipline:** Findings below separate **Verified Facts** (directly confirmed via user-inspected official screens on 15 Dec 2026, repository investigation logs from 14 Dec 2026, or official NAFDAC publications), **Assumptions**, and **Unknowns**. No unauthorized live requests, authentication bypasses, or CAPTCHA circumventions were performed.

### 3.1 Source 1: NAPAMS (`https://registration.nafdac.gov.ng/Home#verify` → `/Home/VerifyProduct`)

1. **Officially documented API?** **No** (Verified Fact). NAPAMS is NAFDAC’s Automated Product Administration and Monitoring System for applicant registration and renewals; no public developer specification or OpenAPI portal is published.
2. **Authenticated API?** **Unknown / Institutional Only**. Client login exists for product applicants/manufacturers, not third-party consumer apps. Any machine-to-machine access requires institutional onboarding via NAFDAC ICT / R&R.
3. **Accessible public data endpoint?** **Browser verification form confirmed** at `https://registration.nafdac.gov.ng/Home#verify`, rendering results at `https://registration.nafdac.gov.ng/Home/VerifyProduct` (Verified Fact from 15 Dec 2026 manual lookup screenshot of `A1-7128`).
4. **Structured JSON responses?** **Unknown** (Unverified). Visual inspection of `https://registration.nafdac.gov.ng/Home/VerifyProduct` shows an ASP.NET-style route rendering a `PRODUCT DETAILS` modal (`"Success, Product found, McVitie's Digestives the original wheat biscuits"`). Whether form submission returns server-rendered HTML or calls an underlying XHR JSON action—and whether it requires an ASP.NET `__RequestVerificationToken` cookie/hidden field—was not probed because live network inspection against `*.nafdac.gov.ng` is restricted.
5. **Publicly downloadable database?** **No** (Verified Fact).
6. **Is automated access permitted?** **Not established / Requires written permission** (`AGENTS.md` §8.1).
7. **Rate limits / usage restrictions?** **Unknown** (undocumented; potential WAF/session/anti-forgery controls).
8. **Official contact for integration access:** **`napamssupport@nafdac.gov.ng`** (Verified Fact — explicitly displayed in the top green official banner of `registration.nafdac.gov.ng/Home/VerifyProduct` on 15 Dec 2026: *"the official support email address for NAPAMS-related issues and enquiries is napamssupport@nafdac.gov.ng"*).
9. **Information reliably returned (Verified from `A1-7128` screenshot on 15 Dec 2026):**
   - `Product Name` → e.g., `McVitie's Digestives the original wheat biscuits`
   - `Product Category` → e.g., `Food`
   - `Product Source` → e.g., `Nigerian Products`
   - `Manufacturer` → e.g., `pladis Foods Nigeria Ltd`
   - `Date Approved` → e.g., `2026-10-27` (ISO `YYYY-MM-DD`)
   - `Expiry Date` → e.g., `2031-10-26` (**Registration certificate expiry**, 5-year validity window—distinct from physical pack shelf-life expiry)
   - `NAFDAC No` → e.g., `A1-7128`
   - `Active Ingredient` → Full food ingredient list with percentages (e.g., `WHEAT FLOUR (47%), VEGETABLE FAT (PALM ORIGIN), WHOLE WHEATMEAL FLOUR (13%), SUGAR, CANE SYRUP, LEAVENING AGENTS...`)
   - **Classification:** **Browser-only interface** (until underlying endpoint and written permission are confirmed via `napamssupport@nafdac.gov.ng`).

### 3.2 Source 2: NAFDAC Greenbook (`https://greenbook.nafdac.gov.ng/`)

1. **Officially documented API?** **No** (Verified Fact). Designed as Nigeria’s public searchable registered drug database and companion mobile app (*NAFDAC Approved Medicines*).
2. **Authenticated API?** **No** (public search requires no login or API key).
3. **Accessible public data endpoint?** **Yes — Publicly accessible structured web-widget endpoint** (Verified Fact from 14 Dec 2026 investigation & 15 Dec 2026 screenshot showing jQuery DataTables `"Processing..."` indicator and `"Showing 1 to 1 of 1 entries (filtered from 9,219 total entries)"`).
4. **Structured JSON responses?** **Yes** — Server-side DataTables JSON payload (`draw`, `recordsTotal`, `recordsFiltered`, `data[...]`) when queried via standard GET with `X-Requested-With: XMLHttpRequest`.
5. **Publicly downloadable database?** **No** native bulk CSV/JSON download link is offered by NAFDAC (third-party commercial scrapers/APIs like EMDEX exist, but TrueLabel prohibits unsanctioned scraping and unverified third-party data).
6. **Is automated access permitted?** **Unclear / Not formally licensed.** While `robots.txt` has an empty `Disallow:` and no CAPTCHA gates public search, `robots.txt` does **not** grant legal permission for automated bulk harvesting or commercial redistribution (`© NAFDAC 2025. All rights reserved.` visible in the Greenbook footer on 15 Dec 2026). Written permission from NAFDAC is required before automated syncing or live querying.
7. **Rate limits / usage restrictions?** No published headers; unthrottled requests risk IP blocking or degrading public healthcare access.
8. **Official contact for integration access:** NAFDAC Drug Registration & Regulatory Affairs (R&R) / ICT Directorate (`nafdac@nafdac.gov.ng`, `reform@nafdac.gov.ng`).
9. **Information reliably returned (Verified from 15 Dec 2026 lookup of `B4-0953` *Amatem 20/120 Softgel*):**
   - Filterable by: `Product Category` (`Drugs`, etc.), `Product Name`, `Active ingredients`, `NAFDAC Reg. No.`, `Applicant name`, `Approval date`.
   - Result table columns:
     - `Product Name` (`Amatem 20/120 Softgel`)
     - `Active Ingredients` (`Artemether, Lumefantrine`)
     - `Product Category` (`Drugs`)
     - `NRN` (`B4-0953` — links to product detail view)
     - `Form` (`Capsule`)
     - `ROA` (`Oral` — Route of Administration)
     - `Strengths` (`20 mg, 120 mg`)
     - `Applicant Name` (`Elbe Pharma Nigeria Limited`)
     - `Approval Date` (`2021-02-25`)
     - `Status` (`Ongoing Renewal`, `Active`, etc.)
   - **Scope Limitation:** Covers `9,219` human medicines, vaccines/biologics, medical devices, herbals/nutraceuticals, and disinfectants—**does not cover general packaged foods, beverages, or bottled water**.
   - **Classification:** **Publicly accessible structured endpoint** (undocumented web-table contract; requires written permission for automated use).

### 3.3 Source 3: NAFDAC Services / iRIMS (`https://services.nafdac.gov.ng/`)

1. **Officially documented API?** **Partially referenced, not publicly published.** Portal UI references developer/verification capabilities, but public developer documentation is not openly published on the web without institutional onboarding.
2. **Authenticated API?** **Institutional / Partner tier requires credentials** (`irims.support@nafdac.gov.ng`). Account login on the portal uses Google reCAPTCHA.
3. **Accessible public data endpoint?** **Yes — Publicly accessible structured endpoint** observed at `GET https://services.nafdac.gov.ng/api/publicaccess/verifyProductRegistration?registration_no=<NRN>` (recorded in `docs/website-verification-investigation.md`, 14 Dec 2026).
4. **Structured JSON responses?** **Yes** (`{ success, status: "valid" | "not_found" | ..., message, data: { registration_no, brand_name, common_name, dosage_form, holder, registration_date, expiry_date } }`).
5. **Publicly downloadable database?** **No**.
6. **Is automated access permitted?** **Unclear without written confirmation**; `/api/publicaccess/` powers the homepage single-product verification widget, not an SLA-backed bulk query contract.
7. **Rate limits / usage restrictions?** Undocumented.
8. **Official contact for integration access:** **`irims.support@nafdac.gov.ng`** and NAFDAC ICT Directorate (Plot 2032, Olusegun Obasanjo Way, Wuse Zone 7, Abuja).
9. **Information reliably returned:** `registration_no`, `brand_name`, `common_name`, `dosage_form`, `holder`, and validity `status`. **Critical limitation:** `registration_date` and `expiry_date` are frequently `null`, active ingredients/strength are omitted, category coverage across legacy food vs. drug numbers is uneven, and **product-name search is not supported**.
   - **Classification:** **Publicly accessible structured endpoint** (for single NRN lookup; unverified for cross-category completeness; formal API requires partner credentials).

### 3.4 Source 4: NAFDAC Recalls and Safety Alerts (`https://nafdac.gov.ng/category/recalls-and-alerts/`)

1. **Officially documented API?** **No** dedicated regulatory recall API; runs on WordPress CMS.
2. **Authenticated API?** **No** for public read access.
3. **Accessible public data endpoint?** **Yes — WordPress REST API** (`GET https://nafdac.gov.ng/wp-json/wp/v2/posts?categories=29`) and XML sitemaps (`https://nafdac.gov.ng/wp-sitemap.xml`).
4. **Structured JSON responses?** **Envelope only** (`id`, `date`, `link`, `title.rendered`, `excerpt.rendered`, `content.rendered`). **Regulatory payload is unstructured HTML prose** (batch numbers, manufacturer names, and pack photos are embedded in paragraphs or tables inside `content.rendered`).
5. **Publicly downloadable database?** **No**.
6. **Is automated access permitted?** `robots.txt` allows public crawling (`Disallow: /wp-admin/`) and exposes `wp-sitemap.xml`, suitable for low-frequency feed polling (e.g., hourly/daily RSS or WP REST check), subject to written confirmation.
7. **Official contact:** `sf.alert@nafdac.gov.ng` / Pharmacovigilance & Post-Market Surveillance Directorate (`0800-1-623322`, PRASCOR SMS `20543`).
8. **Information reliably returned:** Alert title, alert number (in title prose), publication date, canonical URL, and full HTML narrative. **Cannot safely trigger automated `Matches a NAFDAC alert` verdicts straight from raw search hits without structured extraction + human reviewer sign-off** (`validateAlertProvenance` rule).
   - **Classification:** **Publicly accessible structured envelope over unstructured prose** (requires semi-automated ingestion + human curator verification).

---

## 4. Consolidated Evidence, Source URLs & Epistemic Matrix

| Source / Capability | Official URL | Mechanism Classification | Verified Facts (As of 15 Dec 2026) | Assumptions & Unknowns |
|---|---|---|---|---|
| **NAPAMS Verify Product** | `https://registration.nafdac.gov.ng/Home#verify` → `/Home/VerifyProduct` | **Browser-only interface** (wire format unprobed) | Confirmed working for Food (`A1-7128` *McVitie's Digestives*); returns 8 fields including `Manufacturer`, `Date Approved`, 5-year `Expiry Date`, and food `Active Ingredient`; support email is `napamssupport@nafdac.gov.ng`. | **Unknown:** Whether `/Home/VerifyProduct` accepts stateless JSON/form requests or enforces anti-forgery tokens/WAF; whether all legacy beverage/water/cosmetic prefixes resolve. |
| **NAFDAC Greenbook** | `https://greenbook.nafdac.gov.ng/` | **Publicly accessible structured endpoint** (DataTables JSON) | Confirmed `9,219` entries on 15 Dec 2026; lookup `B4-0953` (*Amatem 20/120 Softgel*) returns 10 columns including `Form`, `ROA`, `Strengths`, `Applicant Name`, `Approval Date`, and `Status: Ongoing Renewal`. | **Unknown:** Whether NAFDAC permits scheduled mirroring of the 9,219 rows; how frequently NAFDAC updates Greenbook after approvals/revocations. |
| **NAFDAC iRIMS Verify** | `https://services.nafdac.gov.ng/` (`/api/publicaccess/verifyProductRegistration`) | **Publicly accessible structured endpoint** (NRN-only JSON) | Returns JSON validity for NRN (`04-0411`, `04-1234`) without auth/CAPTCHA; dates often `null`; no name search. | **Unknown:** Exact onboarding process, SLA, and schema of authenticated iRIMS institutional APIs (`irims.support@nafdac.gov.ng`). |
| **NAFDAC Recalls & Alerts** | `https://nafdac.gov.ng/category/recalls-and-alerts/` (`/wp-json/wp/v2/posts?categories=29`) | **Publicly accessible structured endpoint** (WP JSON + HTML body) | Page manually confirmed active on 15 Dec 2026; WP category `29` holds ~403 published recall/alert posts. | **Assumption:** Batch numbers inside prose require human curator review before `isProductionEligible = true` to guarantee zero false recall alarms. |
| **MAS & GS1 Scan2Verify** | `https://nafdac.gov.ng/.../mobile-authentication-service-mas/` | **Unverified / Commercial Partner APIs** | 5 MAS shortcodes (`38351`, `38353`, `38120`, `20966`, `1393`) and local GS1 AI parser (`01`/`10`/`17`/`21`) verified. | **Unavailable publicly:** Live PIN or serial traceability requires bilateral contracts (`traceability@gs1ng.org`, MAS vendors). |

---

## 5. Available Integration Mechanisms & Comparison Table (Phase 5)

| Dimension | 1. Direct Official Partner API (Per-Scan Live Call) | 2. Scheduled Official Registry Synchronization (Local Neon Mirror + Redis) | 3. Direct Unlicensed Public Endpoint Querying (Per-Scan Web JSON/HTML) | 4. Hybrid Architecture (Local Synced Neon Registry + Authorized Cache + Browser Handoff Fallback) |
|---|---|---|---|---|
| **How It Works** | Serverless `/api/verify` calls authenticated NAFDAC partner REST APIs (`iRIMS` / `NAPAMS`) in real time on every scan. | Authorized background worker syncs Greenbook (`9,219` medicines), authorized NAPAMS/iRIMS feeds, and curated WP Alerts into Neon PostgreSQL on a schedule; `/api/verify` queries Neon + Upstash Redis only. | Serverless `/api/verify` calls undocumented Greenbook DataTables, iRIMS `/publicaccess/`, and NAPAMS `/Home/VerifyProduct` live per user request. | **Primary path:** `<50 ms` automatic lookup against synced/curated Neon PostgreSQL + Redis. **Fallback path:** Guided `OfficialCheckCard` handoff (or queued authorized lookup) only on local cache/index miss. |
| **Technical Requirements** | Partner API keys/OAuth (`NAFDAC_IRIMS_API_KEY`, `NAFDAC_NAPAMS_CLIENT_*`), TLS egress, 5s circuit breakers. | Neon Postgres (`RegistryRecord` + `RegistrySyncRun`), Upstash Redis cache, scheduled worker (Vercel Cron / GitHub Actions), written NAFDAC data-sync approval. | Headless HTML/anti-forgery handling for NAPAMS, DataTables query emulation for Greenbook, aggressive rate limiting. | Existing Neon + Upstash stack + scheduled ingestion pipeline for authorized sources + existing `OfficialCheckCard` fallback already shipped in commit `b4e22e8`. |
| **Reliability & Latency** | Medium (`400 ms – 6,000 ms`; fails or degrades whenever NAFDAC portals experience downtime). | **Very High** (`15 ms – 60 ms` p95; 99.9% uptime decoupled from NAFDAC portal outages). | **Low / Fragile** (breaks on DOM/column changes, WAF blocks shared Vercel IPs, frequent timeouts on Nigerian 3G/4G). | **Very High** (`<60 ms` automatic resolution for all synced records; zero dead ends even for newly approved unsynced products). |
| **Maintenance Burden** | Low once contracted (versioned API). | Low–Moderate (schema validation alerts if upstream feed changes during off-peak sync; existing data keeps serving safely). | **Very High** (constant emergency break-fix when web forms or WAF rules change). | Low–Moderate (clean separation between offline ingestion health and online consumer requests). |
| **Cost Implications** | Potential institutional API fees + longer Vercel function execution duration. | **Very Low** (`9,219` Greenbook rows + tens of thousands of food rows occupy `<150 MB` in Neon Postgres; minimal Redis commands). | Higher Vercel wall-clock compute due to 3–5s external waits and retries. | **Very Low** (predictable Neon/Upstash usage; zero per-scan external network wait). |
| **Security Posture** | Strong (mTLS / Bearer auth to official API gateway). | **Strongest** (zero outbound third-party requests from user-facing `/api/verify`; immune to live upstream payload injection). | Weakest (exposed to upstream HTML/JSON drift and shared-IP blocks). | **Strongest** (user-facing API makes zero external NAFDAC calls; sync worker runs in isolated job with strict Zod + provenance gates). |
| **Legal & Compliance** | **Fully Compliant** (requires NAFDAC MoU / API agreement — slow lead time). | **Compliant once authorized in writing** by NAFDAC for periodic read-only synchronization with provenance & freshness attribution. | **Non-Compliant** with `AGENTS.md` §8.1 (*No Unsanctioned Scraping*) and copyright footer (`© NAFDAC 2025`). | **Fully Compliant today and tomorrow** (uses verified curated/authorized local records immediately, expands coverage seamlessly as NAFDAC grants sync/API permissions, and never scrapes). |

---

## 6. Automation Opportunities (Phase 3)

### A. Registration Number Lookup
- **Normalization Fix Required:** Standardize NRN keys at write and query time via `normalizeRegistrationNumber()` (e.g., `A1-7128`, `A1 7128`, and `a1-7128` all index to canonical `normalizedRegistrationNumber = "A1-7128"`). Currently `repository.ts:349` queries raw `registrationNumber` with Prisma `equals`, which misses hyphen/whitespace variations.
- **Scale Feasibility:** Greenbook’s entire national medicine catalog is **9,219 rows** (verified 15 Dec 2026). Even with 50,000–150,000 packaged food, beverage, and water records from NAPAMS, the entire national active NAFDAC product registry fits in **under 200 MB of PostgreSQL storage** with sub-5ms B-tree index lookups.

### B. Multi-Attribute Product Identity Matching
Using data fields confirmed on NAPAMS (`A1-7128`) and Greenbook (`B4-0953`), TrueLabel can automate deterministic comparison across 7 dimensions—provided two domain distinctions are respected:
1. **Product Name & Brand:** Compare OCR/entered `brand + productName` against official `Product Name` (`McVitie's Digestives the original wheat biscuits`, `Amatem 20/120 Softgel`) using token-set + Levenshtein similarity, flagging lookalike spellings (`LOOKALIKE_NAME`).
2. **Manufacturer vs. Applicant / Holder (Critical Distinction):**
   - NAPAMS returns `Manufacturer` (`pladis Foods Nigeria Ltd`) and `Product Source` (`Nigerian Products` vs. imported).
   - Greenbook returns `Applicant Name` (`Elbe Pharma Nigeria Limited` — Nigerian registration holder), which often differs from the foreign contract manufacturer printed on imported medicine packs.
   - **Rule:** Store `manufacturer` and `applicant` in **separate columns** (already supported in `prisma/schema.prisma:120-121`!). Compare pack `manufacturer` against `record.manufacturer` when present, and compare pack `applicant` / `"Marketed by"` / `"Distributed by"` against `record.applicant`. Never fail a medicine solely because pack `manufacturer` != Greenbook `applicant` when `applicant` was not printed or extracted.
3. **Category:** Normalize NAFDAC categories (`Food`, `Drugs`, `Water`, `Beverages`, `Cosmetics`, `Medical Devices`, `Herbals`, `Disinfectants`) to TrueLabel’s `Category` enum. Cross-category collision (e.g., a beverage NRN printed on a medicine carton) is an immediate `Number problem`.
4. **Active Ingredients vs. Food Ingredients:**
   - For **Medicines** (Greenbook `Active Ingredients`: `Artemether, Lumefantrine`), require ingredient token alignment when OCR extracts active ingredients.
   - For **Foods** (NAPAMS `Active Ingredient`: `WHEAT FLOUR (47%), VEGETABLE FAT...`), treat ingredient overlap as **informational/advisory** rather than a critical mismatch, because front-of-pack scans rarely include the back-of-pack ingredient panel.
5. **Strength & Dosage Form / ROA:**
   - Greenbook provides structured `Strengths` (`20 mg, 120 mg`), `Form` (`Capsule`), and `ROA` (`Oral`). Normalize multi-component strengths (`20/120mg` ↔ `20 mg, 120 mg`) so combination antimalarials like *Amatem 20/120 Softgel* match cleanly instead of failing naive string comparison!

### C. Registration Validity (`Approval Date`, `Expiry Date`, `Status`)
- Distinguish three regulatory states** separately from physical pack shelf-life expiry:
  1. `active`: Current valid marketing authorization (`Expiry Date >= today`, e.g., `A1-7128` valid `2026-10-27` to `2031-10-26`).
  2. `ongoing_renewal`: Explicitly shown on Greenbook (`B4-0953` approved `2021-02-25`, `Status: Ongoing Renewal`). Must be treated as **legally active under renewal review** with a transparent informational note—not flagged as an invalid/fake number.
  3. `expired` / `revoked` / `suspended`: Explicitly marked expired/cancelled/withdrawn in NAFDAC records, or past `registeredUntil` without `Ongoing Renewal`.

### D. Recall and Safety Alert Matching
- **Semi-Automated Ingestion Pipeline:** A scheduled job can poll `https://nafdac.gov.ng/wp-json/wp/v2/posts?categories=29` daily to detect newly published recall posts (`id`, `date`, `title`, `link`, `content`), parse candidate NAFDAC numbers and batch codes into a **staging queue (`evidenceClassification = unverified_record`, `isProductionEligible = false`)**, and notify a human reviewer. Once the reviewer confirms the exact affected batch numbers / pack names and signs off (`verifiedBy`, `verifiedAt`), the alert becomes `isProductionEligible = true` for instant Priority 1 matching.

### E. Periodic Synchronization vs. Per-Scan External Requests
- Maintaining a **local, periodically synchronized PostgreSQL registry** is decisively superior to per-scan external HTTP calls for TrueLabel:
  - Eliminates NAFDAC portal latency and downtime from the shopper’s critical path in supermarkets and pharmacies.
  - Prevents Vercel serverless cold-start + timeout cascades (`maxDuration = 25s`).
  - Preserves an immutable provenance trail (`retrievedAt`, `lastVerifiedAt`, `sourceSnapshotHash`, `portalStatus`) for every verification audit record.
  - Enforces explicit freshness rules (`90-day` registry staleness notice, `14-day` alert index freshness notice per `AGENTS.md` §8.4).

---

## 7. Verdict Engine Review & Gaps (Phase 4)

### 7.1 Assessment Against Required Verification Distinctions

| Required State | Current `evaluateVerdict()` (`verdict-engine.ts`) | Current `StructuredVerificationSummary` (`result-mapper.ts`) | Gap Assessment |
|---|---|---|---|
| **1. Official registration record found** | Combined with identity matching into `registry_match` / `registration_verified`. | `registrationStatus: 'REGISTERED'` | **Gap:** When NRN-only input is submitted without pack name/maker, or when pack name mismatches without brand/maker, `verdict-engine.ts` conflates *"record exists"* with *"pack matches record"*. |
| **2. Registration record not found** | Returns `could_not_verify` (if `sourceCoverage: 'partial'`) or `suspicious_discrepancy` (if `complete` or user-confirmed official `not_found`). | `registrationStatus: 'NOT_FOUND'` | **Sound for partial list**, but once an exhaustive category mirror (e.g., full Greenbook drug sync) is active, needs clear wording: *"No registration record found in NAFDAC Greenbook"* without claiming counterfeit contents. |
| **3. Product details match** | `registry_match` / `registration_verified` + mandatory copied-number caveat. | `consistencyChecks` (`match`) | **Critical Bug Found (`identity-matching.ts:148`)**: `productNameMatches === false` does **not** set `isMaterialMismatch = true`! If `brand` and `manufacturer` are omitted, a wrong `productName` still receives `registration_verified` at `verdict-engine.ts:913`! |
| **4. Product details do not match** | `registration_discrepancy` / `suspicious_discrepancy` (`Number problem`). | `REGISTRATION_MISMATCH` + `authenticityStatus: 'SUSPICIOUS'` | Needs multi-ingredient strength normalization (`20/120` vs `20 mg, 120 mg`) and separation of `Applicant Name` vs. `Manufacturer` to prevent false mismatches on genuine medicines. |
| **5. Registration expired** | Merged into `registration_discrepancy` / `suspicious_discrepancy` (`DISCREPANCY_RECORD_INACTIVE_OR_EXPIRED`). | `EXPIRED_REGISTRATION` | **Gap:** Consumer UI shows generic `"Number problem"` for an expired marketing authorization, and `RegistryStatus` lacks `ongoing_renewal` (seen on `B4-0953`). |
| **6. Product appears in official recall** | Priority 1 `alert_match` / `safety_alert` on exact batch or affected-pack name; brand-only match adds `ALERT_ON_BRAND` advisory flag. | `authenticityStatus: 'SUSPICIOUS'` + recall card | **Logic is sound**, but `alert-provenance.ts:77` blocks root-slug `nafdac.gov.ng` WordPress alert permalinks in production. |
| **7. Insufficient evidence** | `could_not_confirm` / `could_not_verify` (`UNCONFIRMED_CRITICAL_FIELD_MISSING`). | `INSUFFICIENT_INFORMATION` | Properly blocks name-only lookups from receiving positive registration verdicts (missing-number gate in `verdict-engine.ts`). |
| **8. Official source unavailable** | `service_unavailable` (`preferConsumerVerdicts: true`) or `could_not_confirm`. | `SOURCE_UNAVAILABLE` | Properly fails closed without turning outages into negative accusations. |

### 7.2 Recommended Two-Axis Evidence-Based Verdict Model (Registration vs. Physical Authenticity)

To uphold the **Copied Number Invariant** (*a counterfeit pack can print a genuine, active NAFDAC registration number*), TrueLabel should formalize a strict **Two-Axis Assessment** where Axis 1 and Axis 2 are computed independently and never conflated:

1. **Axis 1 — Regulatory Registration & Label Consistency (Documentary Check):**
   - `RECALL_ALERT_MATCH` (Priority 1): Exact batch or affected-pack match to a verified NAFDAC recall/alert.
   - `LABEL_REGISTRY_MISMATCH` (Priority 2): Valid NRN exists, but printed product name, dosage form, strength, or category contradicts the official NAFDAC record (strong indicator of a copied/misappropriated NRN).
   - `REGISTRATION_NOT_FOUND_IN_OFFICIAL_REGISTER` (Priority 3): Confirmed absent from an authoritative category register (`complete` synced source or user-verified official register lookup).
   - `REGISTRATION_EXPIRED_OR_INACTIVE` (Priority 4): Record exists in NAFDAC register but authorization is expired/revoked/suspended (distinct from `ONGOING_RENEWAL`).
   - `REGISTRATION_RECORD_FOUND_UNCOMPARED` (Priority 5): NRN-only lookup found an active NAFDAC record (`McVitie's Digestives`, `A1-7128`), displaying official fields so the consumer can compare their pack, **without** claiming the pack matched until pack identity fields are compared.
   - `REGISTERED_AND_LABEL_MATCHES` (Priority 6): Printed NRN, product name, category, strength (for medicines), and maker/applicant align with an active (or `Ongoing Renewal`) official NAFDAC record—**always paired with the non-dismissible copied-number caveat**.
   - `COULD_NOT_CONFIRM` / `SERVICE_UNAVAILABLE` (Fallback): Partial coverage miss (triggers `OfficialCheckCard` handoff), unreadable input, or database timeout.

2. **Axis 2 — Physical Pack Authentication Status (Pack-Level Security Check):**
   - `NOT_AUTHENTICATED_DOCUMENTARY_ONLY` (Default for 99% of food/water and non-serialized scans): Explicitly states that documentary registration was checked, **not** physical contents.
   - `MANUAL_MAS_SMS_AVAILABLE`: Medicine carries an identified MAS scratch panel (`38353`, `1393`, `38351`, `38120`, `20966`); consumer can verify one-time PIN via SMS.
   - `PACK_CODE_AUTHENTICATED` / `PACK_CODE_ALREADY_USED_WARNING`: Only reachable if an authorized MAS or brand-owner serialization API confirms or flags a unique one-time pack code.

---

## 8. Recommended Target Architecture (Phase 5)

We recommend **Approach 4: Hybrid Architecture Centered on Authorized Scheduled Synchronization into Neon PostgreSQL + Upstash Redis Caching + Browser Handoff Fallback**:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                   OFFLINE / SCHEDULED INGESTION PLANE                       │
│  (Runs out-of-band via Cron / Worker — NEVER blocks consumer HTTP requests) │
├─────────────────────────────────────────────────────────────────────────────┤
│  1. Authorized Greenbook / NAPAMS / iRIMS Sync Connectors (once permitted)  │
│     • Throttled, off-peak fetch / partner export import                     │
│     • Strict Zod schema validation + raw payload SHA-256 snapshot hash      │
│     • Upserts into Neon `RegistryRecord` with `normalizedRegistrationNo`    │
│  2. NAFDAC WP Recall Watcher (`/wp-json/wp/v2/posts?categories=29`)         │
│     • Lands new recall posts in `AlertIngestionStaging` (ineligible)        │
│     • Human curator extracts batch numbers & signs off -> `PublicAlert`     │
└────────────────────────────────────┬────────────────────────────────────────┘
                                     │ Writes audited records
                                     ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                     DATA & CACHE PLANE (NEON + UPSTASH)                     │
│  • Neon PostgreSQL: `RegistryRecord`, `PublicAlert`, `RegistrySyncRun`      │
│  • Upstash Redis: Hot NRN lookup cache (12h TTL) + IP sliding rate limits   │
└────────────────────────────────────┬────────────────────────────────────────┘
                                     │ < 50 ms indexed read
                                     ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                   ONLINE CONSUMER VERIFICATION PLANE                        │
│  Scan Photo (Gemini OCR) OR Manual Entry -> `POST /api/verify`              │
│  1. Zero outbound requests to `*.nafdac.gov.ng` during user request         │
│  2. Priority 1 check against `PublicAlert` (exact batch / pack name)        │
│  3. Indexed `normalizedRegistrationNo` lookup in Redis -> Neon              │
│  4. Deterministic Two-Axis Verdict Engine (`src/domain/verdict-engine.ts`)  │
│  5. If record missing from local mirror -> seamless `OfficialCheckCard`     │
│     browser handoff (`user_entered_official` tier) so user never hits a     │
│     dead end while coverage expands.                                        │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Why This Architecture Wins for TrueLabel
1. **Zero Consumer Latency & High Availability:** Grocery shoppers and pharmacy customers get sub-second results on Nigerian mobile networks even when NAFDAC portals are slow or under maintenance.
2. **Regulatory & Legal Integrity:** Avoids unthrottled per-user live scraping from Vercel serverless IPs; gives NAFDAC ICT a clean, low-impact institutional data-sharing pattern (one daily/weekly sync or official export vs. thousands of concurrent consumer hits).
3. **Graceful Progressive Coverage:** Works today with curated records + `OfficialCheckCard` handoff, upgrades medicines immediately once Greenbook sync/API permission is signed (`9,219` products), and upgrades packaged food/water once NAPAMS data sharing or export is approved.

---

## 9. Required Database Changes (Future Implementation Phase — Not Applied)

No destructive changes are required. Additive Prisma migrations to `prisma/schema.prisma` would include:

1. **Extend `enum RegistryStatus`:**
   - Add `ongoing_renewal`, `expired`, `suspended` alongside `active`, `inactive`, `unknown` (matching Greenbook’s verified `Ongoing Renewal` badge on `B4-0953`).
2. **Extend `enum EvidenceClassification` (or provenance mode):**
   - Add `authorized_official_sync` to distinguish records ingested directly from an authorized NAFDAC data feed/sync (with cryptographic payload hash + sync run ID) from manually human-transcribed `independently_verified_official` gazette entries.
3. **Extend `model RegistryRecord`:**
   - `normalizedRegistrationNumber String` with `@@index([normalizedRegistrationNumber])` (fixes hyphen/space lookup misses).
   - `approvalDate DateTime?` (captures NAPAMS `Date Approved` `2026-10-27` and Greenbook `Approval Date` `2021-02-25`).
   - `strength String?` and `routeOfAdministration String?` (captures Greenbook `Strengths` `20 mg, 120 mg` and `ROA` `Oral`).
   - `productSource String?` (captures NAPAMS `Product Source`, e.g., `Nigerian Products`).
   - `portalStatusRaw String?` (preserves verbatim NAFDAC status text, e.g., `"Ongoing Renewal"`).
   - `rawSnapshotHash String?` and `lastSyncRunId String?` (auditability & tamper detection).
4. **Add `model RegistrySyncRun` & `model AlertStagingItem`:**
   - Tracks `sourceId`, `startedAt`, `completedAt`, `recordsScanned`, `recordsUpserted`, `schemaErrors`, `status`, and staging queue for unreviewed WordPress recall posts before human sign-off.

---

## 10. Required Environment Variables (Future Implementation Phase)

Existing `.env.example` already defines `DATABASE_URL`, `DIRECT_URL`, `GEMINI_API_KEY`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN`. Only the following additive server-only variables (never `NEXT_PUBLIC_*`) would be introduced once NAFDAC grants institutional access:

| Variable Name | Scope | Purpose |
|---|---|---|
| `CRON_SECRET` | Server / Vercel Cron | Authenticates scheduled registry & alert sync triggers (`Authorization: Bearer ...`). |
| `NAFDAC_SYNC_ENABLED` | Server | Explicit master gate (`"false"` by default) enabling authorized scheduled background sync jobs only after written NAFDAC approval is logged in `DECISION_REGISTER.md`. |
| `NAFDAC_NAPAMS_API_URL` / `NAFDAC_NAPAMS_CLIENT_ID` / `NAFDAC_NAPAMS_CLIENT_SECRET` | Server (already in `.env.example`) | Credentials if NAFDAC ICT provisions an institutional NAPAMS verification endpoint. |
| `NAFDAC_IRIMS_BASE_URL` / `NAFDAC_IRIMS_API_KEY` | Server (already in `.env.example`) | Credentials if NAFDAC provisions authenticated iRIMS Developer API access. |

---

## 11. Security, Privacy & Regulatory Compliance Considerations

1. **Written Regulatory Authorization Gate:** Under `AGENTS.md` §8.1 and `© NAFDAC 2025. All rights reserved.`, TrueLabel must **not** enable automated Greenbook DataTables harvesting, iRIMS `/publicaccess/` polling, or NAPAMS form submission until written authorization or API credentials are received from NAFDAC (`napamssupport@nafdac.gov.ng`, `irims.support@nafdac.gov.ng`) and logged in `docs/product-governance/DECISION_REGISTER.md`.
2. **SSRF, Host Allowlisting & Redirect Prohibition:** All server-side sync connectors must route exclusively through `assertSafeExternalUrl()` (`src/lib/server/verification-cache.ts:20`) enforcing HTTPS port 443, `redirect: 'error'`, and exact host allowlisting (`greenbook.nafdac.gov.ng`, `registration.nafdac.gov.ng`, `services.nafdac.gov.ng`, `nafdac.gov.ng`).
3. **Untrusted Upstream Data Sanitization:** Any text ingested from NAFDAC web endpoints or WordPress JSON (`title.rendered`, `product_name`, `Active Ingredient`) must be HTML-stripped, length-capped, validated via strict Zod schemas, and rendered strictly as React text nodes (never `dangerouslySetInnerHTML`).
4. **NDPA & Zero-PII / Zero-Image Persistence:** Registry synchronization deals strictly with public product metadata. Consumer photos remain in-memory only, MAS scratch PINs remain masked (`[PROTECTED_PIN]`), and consumer IP rate-limit buckets remain SHA-256 hashed.
5. **Non-Authentication Invariant:** Even with 100% live or synced NAFDAC database coverage, TrueLabel must retain the mandatory copied-number caveat on every `Registered and matches` screen and never describe a product as `"genuine"`, `"authentic"`, `"original"`, or `"safe"`.

---

## 12. Phased Implementation Roadmap (Subject to Owner & Regulatory Approval)

### Phase A — Pre-Integration Domain & Provenance Fixes (Immediate, Zero External Calls)
1. Fix `identity-matching.ts:148` & `verdict-engine.ts:519,913` so `productNameMatches === false` prevents `registration_verified` and triggers a discrepancy when pack name conflicts with record name.
2. Add `registration.nafdac.gov.ng` to `EXACT_APPROVED_NAFDAC_DOMAINS` (`alert-provenance.ts:46-52`) and update `APPROVED_NOTICE_PREFIXES` (`alert-provenance.ts:77`) to accept verified single-post recall slugs on `nafdac.gov.ng`.
3. Separate `applicant` vs. `manufacturer` comparison in `identity-matching.ts` / `consistency.ts`, normalize combination medicine strengths (`20/120 mg` ↔ `20 mg, 120 mg`), and update `OfficialCheckCard` entry sheet labels to match the real NAPAMS (`Manufacturer`, `Date Approved`, `Expiry Date`) and Greenbook (`Applicant Name`, `Status: Ongoing Renewal`) field labels confirmed on 15 Dec 2026.
4. Add `normalizedRegistrationNumber` column and index to `RegistryRecord`.

### Phase B — Regulatory Outreach & Curated High-Volume Seed Expansion (Weeks 1–3)
1. Send formal technical data-sharing / API access requests to **`napamssupport@nafdac.gov.ng`** (NAPAMS Food/Water verification) and **`irims.support@nafdac.gov.ng`** / NAFDAC ICT & Drug R&R (Greenbook & iRIMS medicine sync), specifying read-only, rate-limited synchronization and TrueLabel’s strict non-certification consumer-safety stance.
2. Expand manually verified, auditor-signed (`isProductionEligible: true`) Neon records for top high-velocity Nigerian household staples (packaged foods, sachet/bottled water brands, antimalarials, analgesics, pediatric syrups) and verified 2025–2026 NAFDAC recall notices.

### Phase C — Authorized Scheduled Sync Pipeline (Upon Written NAFDAC Approval)
1. Implement `RegistrySyncRun` + authorized Greenbook (`9,219` medicines) and NAPAMS/iRIMS sync jobs triggered off-peak via `CRON_SECRET`, writing normalized, provenance-stamped records to Neon PostgreSQL and invalidating stale Upstash Redis keys.
2. Implement the WordPress Category `29` Recall Staging Watcher with mandatory human reviewer sign-off before production activation.

---

## 13. Risks and Unresolved Questions

1. **Regulatory Lead Time Risk:** NAFDAC ICT / R&R approval for NAPAMS or Greenbook synchronization may require formal corporate/NGO registration documents or an MoU. *Mitigation:* The Hybrid architecture keeps TrueLabel 100% operational via curated high-frequency records + the `OfficialCheckCard` browser handoff while approval is pending.
2. **NAPAMS Wire Protocol Unknown:** Because live probing of `https://registration.nafdac.gov.ng/Home/VerifyProduct` was prohibited in this audit, it is unknown whether NAPAMS exposes a stateless JSON API behind its modal or relies on stateful ASP.NET anti-forgery tokens. *Resolution:* Ask `napamssupport@nafdac.gov.ng` directly for their supported verification API specification (or request explicit owner permission before inspecting browser DevTools Network tab headers during a manual human lookup).
3. **Imported Medicine Manufacturer vs. Applicant Mismatch Risk:** Greenbook lists only the Nigerian `Applicant Name` in its summary table (`B4-0953` → *Elbe Pharma Nigeria Limited*), whereas many imported drug cartons prominently display the foreign manufacturing plant. *Mitigation:* Prompt Gemini OCR to extract both `Manufactured by` and `Marketed by / NAFDAC Holder` separately, and avoid flagging a mismatch when pack `Manufacturer` differs from Greenbook `Applicant Name` unless pack `Applicant` also conflicts.
4. **Greenbook `Ongoing Renewal` Semantics:** Products like `B4-0953` (*Amatem 20/120 Softgel*, approved `2021-02-25`) carry `Status: Ongoing Renewal` more than 5 years after initial approval. Treating `2021-02-25 + 5 years` as expired without honoring `Ongoing Renewal` would falsely flag active medicines on Nigerian pharmacy shelves.

---

## 14. Final Recommendation

1. **Do NOT flip `NAFDAC_LIVE_LOOKUP = true` for per-scan live scraping.** Synchronous per-scan requests to undocumented government web widgets are legally unsanctioned, fragile on mobile networks, and blocked by production provenance validators today.
2. **Adopt the Hybrid Local-Mirror Architecture (Approach 4):** Serve all consumer scans automatically in `<50 ms` from **Neon PostgreSQL + Upstash Redis**, populated via **human-verified high-frequency seeds immediately** and **authorized scheduled NAFDAC synchronization** once `napamssupport@nafdac.gov.ng` / `irims.support@nafdac.gov.ng` grant written permission—retaining the `OfficialCheckCard` browser handoff strictly as a safety net for unsynced long-tail products.
3. **Approve Phase A Domain Remediation Next:** Before ingesting larger datasets, approve fixing the 4 concrete domain/provenance bugs uncovered in this audit (`identity-matching.ts` product-name mismatch bypass, `registration.nafdac.gov.ng` domain allowlist omission, `Applicant Name` vs. `Manufacturer` separation, and `Ongoing Renewal` status support).
