# TrueLabel: Live Provider Integration Audit (Code-Level Review)

**Audit Date:** 24 November 2026  
**Auditor:** Principal Backend Engineer & External API Integration Auditor  
**Branch:** `feat/consumer-verification-overhaul`  
**Base Commit:** `1f7dea0` on `main`  
**Audit Scope:** Verification providers, provider interfaces, orchestrator, database queries, and consuming API routes.

---

## 1. Executive Summary

A comprehensive code-level audit was conducted across the newly implemented verification provider architecture in `src/domain/providers/` and its consumption in `src/app/api/verify/route.ts`.

The core findings of this audit are:
1. **No Real Live Authoritative Integration Is Currently Operational**: None of the external regulatory services (NAFDAC Green Book, NAFDAC iRIMS, NAFDAC NAPAMS, MAS providers, or GS1 Nigeria / NAFDAC TIS) are currently actively verifying products against live, authorized external production endpoints.
2. **Local Database & Curated Data Reliance**: All working verification verdicts are generated strictly from the local Neon PostgreSQL database (`prisma.registryRecord`, `prisma.alert`) or in-memory fallback fixtures (`CURATED_REGISTRY_RECORDS`, `CURATED_PUBLIC_ALERTS`).
3. **Speculative / Non-Existent Endpoints**: `NafdacGreenbookProvider` attempts outbound HTTP GET calls to `https://greenbook.nafdac.gov.ng/api/v1/search`, which is a speculative URL that does not exist on the official portal. It consistently fails closed to `status: 'unavailable'`.
4. **GS1 Traceability Is Purely Parsing**: `Gs1TraceabilityProvider` performs accurate local regex parsing and Modulo-10 check-digit validation, but in the default absence of an API key, it classifies any valid barcode carrying a serial number as `'verified_traceable'` without contacting any authoritative database.
5. **MAS Authentication Is Manual SMS Guidance or Mock**: Scratch-off PIN verification relies on hardcoded mock responses for `TEST-` codes and falls back to manual SMS instructions (e.g., text PIN to `38353` or `1393`) for all real consumer pins.
6. **Orchestrator Bypass in Standard Scans**: `POST /api/verify` bypasses the `VerificationOrchestrator` entirely whenever a registration number is detected and no scratch PIN or barcode is submitted, falling back directly to local database queries via `verifyConfirmedPack`.

---

## 2. Detailed Audit of Every Provider

### 2.1 Statutory Registry Provider
*File path:* `src/domain/providers/statutory-registry-provider.ts`

| Audit Question | Assessment & Code Reference |
|---|---|
| **1. Real outbound HTTP request?** | **NO.** Zero HTTP requests. |
| **2. Exact URL & HTTP method?** | None. |
| **3. Official & documented endpoint?** | N/A (no endpoint called). |
| **4. Authentication required?** | PostgreSQL connection credentials via `DATABASE_URL` / `DIRECT_URL`. |
| **5. Real external response parsed?** | **NO.** Reads local Prisma query results or curated array elements. |
| **6. Sourced from local Prisma DB?** | **YES.** Line 49 calls `findRegistryRecordDetailed()` in `src/lib/db/repository.ts` (lines 346–357), querying `prisma.registryRecord`. |
| **7. Returns mocked / hardcoded data?** | **YES (fallback mode).** When DB is not configured or in unit test mode, lines 144–170 query in-memory `CURATED_REGISTRY_RECORDS` (e.g. Emzor `04-0411`, Swiss Pharma `04-1234`, Golden Penny `A0-1234`). |
| **8. Only parses / normalizes input?** | Normalizes registration numbers via `normalizeRegistrationNumber` (line 35) and text via `normalizeText` (lines 121–123). |
| **9. Falls back to SMS instructions?** | **NO.** |
| **10. Distinguishes unavailable from negative?** | **YES.** Lines 51–61 evaluate `lookup.lookupFailedOrTimedOut` and return `status: 'unavailable'` on connection termination, or `status: 'not_found'` when the query completes with zero matches (lines 63–71). |

---

### 2.2 NAFDAC Greenbook Provider
*File path:* `src/domain/providers/nafdac-greenbook-provider.ts`

| Audit Question | Assessment & Code Reference |
|---|---|
| **1. Real outbound HTTP request?** | **YES (attempted).** Lines 94–101 and 217–224 execute `fetch(searchUrl, { method: 'GET', ... })`. |
| **2. Exact URL & HTTP method?** | `GET ${baseUrl}/api/v1/search?q=${normInput}` (lines 90, 213). Default base URL: `https://greenbook.nafdac.gov.ng` (line 49). |
| **3. Official & documented endpoint?** | **NO. Speculative / Fictional.** The official portal `https://greenbook.nafdac.gov.ng` does not publish or operate a public `/api/v1/search` JSON REST API. |
| **4. Authentication required?** | None configured. Uses generic header `'User-Agent': 'TrueLabel-Verification-Engine/4.0'` (lines 98, 221). |
| **5. Real external response parsed?** | **NO in practice.** The code attempts `await response.json()` on lines 130 and 252, but because the endpoint does not exist on the live portal, the request fails at the network level (lines 102–114) or returns non-200 (lines 118–128). |
| **6. Sourced from local Prisma DB?** | **NO.** Does not connect to Prisma. |
| **7. Returns mocked / hardcoded data?** | **NO.** Does not return mock data, but consistently fails closed to `status: 'unavailable'`. |
| **8. Only parses / normalizes input?** | Normalizes registration number via `normalizeRegistrationNumber` (line 60). |
| **9. Falls back to SMS instructions?** | **NO.** |
| **10. Distinguishes unavailable from negative?** | In theory lines 108 and 135 distinguish them, but in practice because the endpoint is non-existent, it can never reach `status: 'matched'` or true `status: 'not_found'`. It always returns `status: 'unavailable'`. |

---

### 2.3 Public Safety Alert Provider
*File path:* `src/domain/providers/safety-alert-provider.ts`

| Audit Question | Assessment & Code Reference |
|---|---|
| **1. Real outbound HTTP request?** | **NO.** Zero HTTP requests. |
| **2. Exact URL & HTTP method?** | None. |
| **3. Official & documented endpoint?** | N/A (no endpoint called). |
| **4. Authentication required?** | PostgreSQL connection credentials via `DATABASE_URL`. |
| **5. Real external response parsed?** | **NO.** |
| **6. Sourced from local Prisma DB?** | **YES.** Line 26 calls `findAlertMatch` in `src/lib/db/repository.ts` (lines 506–625), querying `prisma.alert.findMany()`. |
| **7. Returns mocked / hardcoded data?** | **YES (fallback mode).** In non-production or when the database has no alerts, queries in-memory array `CURATED_PUBLIC_ALERTS` (lines 627–730 in `repository.ts`), containing synthetic fixtures `alert-2026-088` and `alert-2025-112`. |
| **8. Only parses / normalizes input?** | Text normalized via `normalizeText` inside `findAlertMatch`. |
| **9. Falls back to SMS instructions?** | **NO.** |
| **10. Distinguishes unavailable from negative?** | **YES.** If query throws, returns `status: 'error'` (line 90). If no alert matches, returns `status: 'no_alert'` (line 39). If brand matches, returns `status: 'brand_advisory_only'` (line 67). |

---

### 2.4 NAFDAC MAS Authentication Provider
*File path:* `src/domain/providers/mas-authentication-provider.ts`

| Audit Question | Assessment & Code Reference |
|---|---|
| **1. Real outbound HTTP request?** | **NO in standard deployment.** Outbound `fetch` on line 148 is guarded by `if (activeKey)` on line 137. In standard deployments, all provider API keys are unset. |
| **2. Exact URL & HTTP method?** | Speculative URLs: `POST https://api.sproxil.com/v2/verify` (line 145) or `POST https://api.mpedigree.net/v1/auth` (line 146). |
| **3. Official & documented endpoint?** | **NO.** Generic speculative URLs. Live MAS integrations require brand-specific enterprise credentials and negotiated provider endpoints. |
| **4. Authentication required?** | `Authorization: Bearer ${activeKey}` (line 152). |
| **5. Real external response parsed?** | **NO.** |
| **6. Sourced from local Prisma DB?** | **NO.** Scratch PINs are not persisted in database. |
| **7. Returns mocked / hardcoded data?** | **YES.** Lines 89–126 check `if (code.toUpperCase().startsWith('TEST-'))`: returns hardcoded `authenticated`, `already_verified`, or `invalid_code`. |
| **8. Only parses / normalizes input?** | Trims input (line 72) and inspects brand hints (lines 37–67). |
| **9. Falls back to SMS instructions?** | **YES.** Lines 195–206: For all real consumer codes without commercial API keys, returns `status: 'unsupported_provider'` and directs user to send free SMS to `38353` (Sproxil) or `1393` (mPedigree). |
| **10. Distinguishes unavailable from negative?** | For SMS guidance, it performs no verification and simply instructs the user to check via SMS. |

---

### 2.5 GS1 Traceability Provider
*File path:* `src/domain/providers/gs1-traceability-provider.ts`

| Audit Question | Assessment & Code Reference |
|---|---|
| **1. Real outbound HTTP request?** | **NO in standard deployment.** `fetch` on line 210 is guarded by `if (this.apiKey && process.env.NODE_ENV === 'production')` on line 205. With `GS1_NIGERIA_API_KEY` unset, no network call is made. |
| **2. Exact URL & HTTP method?** | Speculative: `POST ${baseUrl}/v1/verify` where `baseUrl = https://traceability.gs1ng.org/api` (lines 149, 210). |
| **3. Official & documented endpoint?** | **NO.** Placeholder URL. NAFDAC Traceability Strategy / GS1 Nigeria Scan2Verify onboarding requires dedicated endpoint credentials. |
| **4. Authentication required?** | `Authorization: Bearer ${this.apiKey}` (line 214). |
| **5. Real external response parsed?** | **NO.** |
| **6. Sourced from local Prisma DB?** | **NO.** |
| **7. Returns mocked / hardcoded data?** | **YES (CRITICAL AUDIT FINDING).** Lines 277–296: In default fallback mode (no API key), any barcode containing a serial number (AI 21) is assigned `status: 'verified_traceable'`, and `brandOwner: 'GS1 Nigeria Member Enterprise'` if the prefix starts with 615! |
| **8. Only parses / normalizes input?** | **YES.** Executes regex parsing of Application Identifiers (lines 66–136) and computes Modulo-10 check digits (lines 18–30). |
| **9. Falls back to SMS instructions?** | **NO.** |
| **10. Distinguishes unavailable from negative?** | **NO.** Local fallback mode assumes any parsed barcode with a serial number is verified, without querying an authoritative database. |

---

### 2.6 Verification Orchestrator
*File path:* `src/domain/providers/verification-orchestrator.ts`

| Audit Question | Assessment & Code Reference |
|---|---|
| **1. Real outbound HTTP request?** | Delegates to child providers (`StatutoryRegistryProvider`, `NafdacGreenbookProvider`, `NafdacSafetyAlertProvider`, `NafdacMasAuthenticationProvider`, `Gs1TraceabilityProvider`). |
| **2. Exact URL & HTTP method?** | None directly. |
| **3. Official & documented endpoint?** | N/A. |
| **4. Authentication required?** | None directly. |
| **5. Real external response parsed?** | Aggregates child provider outputs. |
| **6. Sourced from local Prisma DB?** | Via `StatutoryRegistryProvider` and `NafdacSafetyAlertProvider`. |
| **7. Returns mocked / hardcoded data?** | Propagates mock/curated outputs from child adapters. |
| **8. Only parses / normalizes input?** | Maps fields into `evaluateVerdict()`. |
| **9. Falls back to SMS instructions?** | Passes through MAS SMS instructions. |
| **10. Distinguishes unavailable from negative?** | Tracks `evidence.registrationResult?.status === 'unavailable'` and passes `lookupFailedOrTimedOut: true` to `evaluateVerdict` (line 238). |

---

### 2.7 Consuming API Route
*File path:* `src/app/api/verify/route.ts`

- **CRITICAL AUDIT FINDING — ORCHESTRATOR BYPASS**:
  Lines 83–120 check:
  ```ts
  if (
    validatedInput.authenticationCode ||
    validatedInput.barcodeData ||
    validatedInput.isNameSearch
  ) {
    const orchestrator = new VerificationOrchestrator();
    return ...;
  }
  ```
  Lines 121–138:
  ```ts
  // Standard packaging check path
  const verdictResult = await verifyConfirmedPack({ ... });
  ```
  **Result**: When a user performs a standard camera scan or manual entry with a registration number and no scratch PIN or barcode data, **the `VerificationOrchestrator` is completely bypassed**. The app invokes `verifyConfirmedPack` in `src/lib/db/repository.ts` (lines 739–750), which queries only the local Prisma database (`prisma.registryRecord` and `prisma.alert`).

---

## 3. Greenbook Audit

- **Website**: `https://greenbook.nafdac.gov.ng/`
- **Audit Conclusion**: **NOT LIVE (ACCESS REQUIRED)**.
- **Evidence**:
  1. `NafdacGreenbookProvider` targets `GET https://greenbook.nafdac.gov.ng/api/v1/search?q=${normInput}`.
  2. NAFDAC Green Book is a public web search portal for registered human medicines. It does not publish an open JSON API at `/api/v1/search`.
  3. Live requests to this path return HTTP 404 or connection failures, causing the provider to catch `_networkErr` or `!response.ok` and return `status: 'unavailable'`.
  4. In `VerificationOrchestrator` (line 124–145), `queryRegistration` queries `StatutoryRegistryProvider` first. If `StatutoryRegistryProvider` does not find the record, it tries `NafdacGreenbookProvider`. Because `NafdacGreenbookProvider` returns `unavailable`, the orchestrator marks `lookupFailedOrTimedOut: true` on line 238, forcing the verdict to `service_unavailable` or `could_not_confirm`.
  5. **Data Access Requirements**: An official partnership or formal data-sharing authorization from NAFDAC is required to obtain structured weekly gazette extracts or direct database/API replication. Automated scraping of the public portal without written permission violates NAFDAC terms of service.

---

## 4. iRIMS Integration Gap

- **Portal**: `https://services.nafdac.gov.ng/`
- **Audit Conclusion**: **NOT IMPLEMENTED**.
- **Evidence**:
  1. Although `.env.example` lists `NAFDAC_IRIMS_BASE_URL` and `NAFDAC_IRIMS_API_KEY`, **there is zero source code in `src/` that implements an iRIMS adapter or references these environment variables**.
  2. A codebase grep for `IRIMS` returns zero provider references:
     ```
     src\domain\alert-provenance.ts (provenance URL regex)
     src\domain\registry-provenance.ts (provenance URL regex)
     src\domain\verdict-engine.ts (copy recommendation)
     ```
  3. No developer documentation was obtained from NAFDAC.
  4. **Access Requirements**: Integrating iRIMS requires:
     - Formal registration as a technology partner or authorized applicant.
     - Obtaining the official iRIMS API documentation from `irims.support@nafdac.gov.ng`.
     - Requesting sandbox API keys and IP whitelisting for TrueLabel server endpoints.
     - Signing a statutory regulatory data-protection agreement.

---

## 5. MAS Authentication Audit

- **Official MAS Providers**:
  - PharmaSecure: Shortcode `38351`
  - Sproxil: Shortcode `38353`
  - Savanté: Shortcode `38120`
  - UBQ-t / Kezzler: Shortcode `20966`
  - mPedigree: Shortcode `1393`
- **Audit Conclusion**: **MANUAL SMS GUIDANCE** (with **MOCKED** test harness).
- **Evidence**:
  1. Automated in-app verification does not call any live MAS verification backend.
  2. For non-test inputs, `NafdacMasAuthenticationProvider` (lines 197–206) returns `status: 'unsupported_provider'` with the message:
     > *"Direct app verification for this scratch code requires brand owner partnership. To authenticate this pack free of charge, send an SMS with the PIN to [shortcode] on any Nigerian mobile network."*
  3. For test inputs starting with `TEST-`, lines 89–126 return hardcoded responses for unit testing.
  4. **Security & Privacy Audit for Scratch PINs**:
     - *Storage*: Scratch PINs are **not** persisted to Neon PostgreSQL (no column exists in `RegistryRecord`, `Scan`, or `ShareRecord`).
     - *Client Session*: Scratch PINs are **not** stored in browser `sessionStorage` (`PackSessionData` in `pack-store.ts` omits `authenticationCode`).
     - *Logs*: PINs are not logged in plaintext application logs.
     - *Transmission*: PINs are transmitted in the body of `POST /api/verify`. If a Zod validation error occurs, Zod error payloads could echo the code back in the response.

---

## 6. GS1 / NAFDAC Traceability Audit

- **Audit Conclusion**: **PARSING ONLY** (with Misleading Local Status).
- **Evidence**:
  1. `calculateGtinCheckDigit` and `validateGtin` accurately implement the GS1 Modulo-10 algorithm.
  2. `parseGs1DataMatrix` accurately parses GS1 Application Identifiers:
     - `(01)`: 14-digit GTIN
     - `(10)`: Batch / Lot number
     - `(17)`: Expiry date (`YYMMDD` converted to `YYYY-MM-DD`)
     - `(21)`: Serial number
  3. **Misleading Local Behavior**: In `Gs1TraceabilityProvider.resolveTraceability` (lines 277–296), when `apiKey` is absent (the default), the provider evaluates:
     ```ts
     const isNigerianGtin = normGtin.startsWith('0615') || normGtin.startsWith('615');
     return {
       status: parsedSerial ? 'verified_traceable' : 'gtin_registered',
       brandOwner: isNigerianGtin ? 'GS1 Nigeria Member Enterprise' : undefined,
       ...
     };
     ```
     **Risk**: Assigning `status: 'verified_traceable'` merely because a barcode is syntactically well-formed and carries a serial number falsely implies that the pack was verified against the NAFDAC Traceability Information System (TIS). A counterfeiter can easily print a syntactically valid GS1 DataMatrix string.
  4. **Access Requirements**: Real traceability verification requires:
     - Official onboarding with GS1 Nigeria (`traceability@gs1ng.org`).
     - Authorized API credentials to query the GS1 Registry Platform (GRP) / NAFDAC TIS Scan2Verify endpoint.

---

## 7. Safety Alert Audit

- **Audit Conclusion**: **LOCAL DATA ONLY**.
- **Evidence**:
  1. `NafdacSafetyAlertProvider` makes zero outbound HTTP calls. It queries `prisma.alert` or `CURATED_PUBLIC_ALERTS`.
  2. **Ingestion & Freshness**: There is no live RSS feed, webhook, or polling job fetching new public alerts from `https://nafdac.gov.ng/category/public-alerts`. Alerts can only enter TrueLabel through manual database seeding or manual admin inserts.
  3. **Synthetic Alert Protection**: In production (`process.env.NODE_ENV === 'production'`), `validateAlertProvenance()` in `src/domain/alert-provenance.ts` strictly filters out any alert with `isSyntheticFixture: true` or `evidenceClassification !== 'independently_verified_official'`. This ensures synthetic fixtures (`alert-2026-088` and `alert-2025-112`) cannot trigger an alert verdict in production.

---

## 8. Verification Flow & Orchestration Trace

### Journey A: Camera Capture $\rightarrow$ Result
```
[User captures photo at /scan/capture]
       │
       ▼
[sessionStorage stores capturedPreviewUrl]
       │
       ▼
[/scan/reading calls POST /api/scans]
       │ (Gemini 1.5 Flash extracts packaging text)
       ▼
[/scan/reading calls POST /api/verify]
       │
       ├─► Has authenticationCode OR barcodeData OR isNameSearch?
       │        │
       │        ├─► YES: Calls VerificationOrchestrator
       │        │
       │        └─► NO (Standard Scan with regNo): Calls verifyConfirmedPack()
       │                 │
       │                 ▼
       │            [Bypasses Orchestrator!]
       │            [Queries Prisma DB & Curated Records ONLY]
       ▼
[Verdict computed deterministically]
       │
       ▼
[Direct navigation to /result]
```

### Journey B: Manual Entry $\rightarrow$ Result
```
[User enters details at /review/enter]
       │
       ▼
[Form submitted]
       │
       ├─► regNo omitted OR scratchCode entered: Calls VerificationOrchestrator
       │
       └─► regNo entered AND scratchCode empty: Calls verifyConfirmedPack() (Local DB only)
       ▼
[Verdict computed deterministically]
       │
       ▼
[Direct navigation to /result]
```

---

## 9. Provider Readiness Matrix

| Provider | Actual outbound call | Authoritative source | Live verification | Access required | Status |
|---|---|---|---|---|---|
| **Greenbook** | YES (`GET /api/v1/search`) | NAFDAC Green Book (speculative URL) | NO (endpoint 404s/fails) | NAFDAC ICT formal API/export access | **ACCESS REQUIRED** |
| **iRIMS** | NO (zero code) | NAFDAC iRIMS (`services.nafdac.gov.ng`) | NO | `irims.support@nafdac.gov.ng` developer account & keys | **NOT IMPLEMENTED** |
| **MAS providers** | NO (speculative fetch gated behind unset keys) | Sproxil (`38353`), mPedigree (`1393`), PharmaSecure (`38351`) | NO (in-app validation not live) | Commercial enterprise aggregator contracts with MAS providers | **MANUAL SMS GUIDANCE** |
| **GS1 / NAFDAC TIS** | NO (speculative fetch gated behind unset keys) | GS1 Nigeria / NAFDAC TIS Scan2Verify | NO (local syntax parsing only) | GS1 Nigeria (`traceability@gs1ng.org`) onboarding | **PARSING ONLY** |
| **NAFDAC safety alerts** | NO (local database query) | Curated NAFDAC public alert notices | NO (no live scraping/RSS) | NAFDAC portal RSS/API ingestion approval | **LOCAL DATA ONLY** |
| **Local statutory registry** | NO (local PostgreSQL query) | Neon DB (`prisma.registryRecord`) & curated gazette seed | NO (static database snapshot) | Neon production database connection | **LOCAL DATA ONLY** |

---

## 10. Real-Product Verification Readiness

To test TrueLabel against real products without fabricating responses:

1. **Known Official Greenbook Record**:
   - Product: *Emzor Paracetamol 500mg Tablets*
   - NRN: `04-0411`
   - Green Book Detail URL: `https://greenbook.nafdac.gov.ng/products/details/5863`
   - Active validity: Through 2028-03-27.
   - Current TrueLabel behavior: Seeded in DB as `unverified_record` (production-ineligible pending independent human audit). In development, returns `could_not_confirm`. Once audited and marked `independently_verified_official`, returns `registration_verified`.

2. **Known Official iRIMS Verification**:
   - Requires access to an active applicant filing on `services.nafdac.gov.ng` or formal applicant registration number. Cannot be tested until NAFDAC developer credentials are provided.

3. **Known Active NAFDAC Safety Alert**:
   - Contaminated pediatric cough mixtures containing Diethylene Glycol (DEG) / Ethylene Glycol (EG) (NAFDAC Alert 010/2023 / Notice No. 2024/022).
   - Once genuine alert details and affected batch numbers are seeded with `evidenceClassification: 'independently_verified_official'`, scanning an affected batch correctly triggers `safety_alert`.

4. **Medicine with MAS Authentication Scheme**:
   - Product: *Lonart DS (Artemether 80mg / Lumefantrine 480mg)* or *Coartem 20/120*.
   - These carry scratch-off labels with SMS shortcode `38353` (Sproxil) or `1393` (mPedigree).
   - In TrueLabel, entering this PIN correctly routes the consumer to send an SMS to the statutory shortcode for free instant verification.

5. **Serialized GS1 Product**:
   - Pharmaceutical cartons participating in the NAFDAC Traceability Strategy pilot carrying GS1 DataMatrix (AI 01 GTIN starting with `0615`, AI 10 Batch, AI 17 Expiry, AI 21 Serial).
   - TrueLabel parses these fields accurately, but must NOT claim `verified_traceable` until connected to the live GS1 Nigeria resolver.

---

## 11. Security, Privacy & Integrity Recommendations

1. **Remediate GS1 Traceability Overclaiming**:
   - Update `Gs1TraceabilityProvider`: When no API key is present, assign `status: 'gtin_registered'` or `'not_traceable'` rather than `'verified_traceable'`. It should clearly state *"Barcode structure valid (Local GS1 check); live serialization check requires GS1 Nigeria integration."*
2. **Harmonize Orchestrator Routing**:
   - In `src/app/api/verify/route.ts`, pass all verification requests through `VerificationOrchestrator` rather than branching away to `verifyConfirmedPack()`. This ensures consistent provider telemetry and prevents adapter disconnection.
3. **Handle Speculative Greenbook Endpoint Gracefully**:
   - In `NafdacGreenbookProvider`, if the endpoint fails to connect or 404s, return `status: 'unavailable'` with an explicit note, but do NOT let this failure force a `lookupFailedOrTimedOut: true` when a valid local statutory record is found.
4. **Implementation Sequence Before Claiming "Live Verification"**:
   - *Phase 1 (Immediate)*: Keep local statutory database as primary authoritative source; display explicit label *"Verified against curated statutory register snapshot"*.
   - *Phase 2 (Regulatory Access)*: Apply for official GS1 Nigeria onboarding (`traceability@gs1ng.org`) and NAFDAC Greenbook structured access.
   - *Phase 3 (MAS Commercial)*: Negotiate aggregator contracts with Sproxil and mPedigree for in-app scratch PIN resolution.
