# TrueLabel: Website-Based Regulatory Verification Investigation Report

**Date:** 14 December 2026  
**Scope:** Pre-implementation technical, legal, and policy investigation of official Nigerian product verification portals (`greenbook.nafdac.gov.ng`, `services.nafdac.gov.ng`, `nafdac.gov.ng`, `gs1ng.org`) and existing TrueLabel architecture.

---

## 1. Existing Architecture Assessment

- **Framework & Database**: Next.js 15 App Router, TypeScript strict mode, Prisma ORM on Neon Serverless PostgreSQL (`prisma/schema.prisma`).
- **OCR Pipeline**: `POST /api/scans` and `POST /api/extract` call Gemini Vision (`GEMINI_API_KEY`) to extract `registrationNumber`, `brandName`, `productName`, `manufacturer`, `batchNumber`, `manufactureDate`, `expiryDate`, `strength`, `dosageForm`, `activeIngredients`, `printedDirections`, `barcodeData`, `serialNumber`, `confidenceScore`, and `category`.
- **Caching & Rate Limiting Gap**: `@upstash/redis` is installed and `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are present in `.env`, but zero server modules previously used Redis for response caching or outbound rate limiting.
- **Verification Engine**: `VerificationOrchestrator` (`src/domain/providers/verification-orchestrator.ts`) evaluates deterministic rules via `evaluateVerdict()` (`src/domain/verdict-engine.ts`), keeping AI strictly scoped to text extraction. Previously, `NafdacGreenbookProvider` targeted a non-existent `/api/v1/search` URL and had no iRIMS adapter.

---

## 2. Official Website Investigation Findings

### 2.1 NAFDAC Green Book (`https://greenbook.nafdac.gov.ng/`)
- **`robots.txt`**: Returns HTTP 200 (`User-agent: * Disallow:` — empty disallow list).
- **CAPTCHA / Auth**: None on public catalog search (`no CAPTCHA`, `no login required`).
- **Observed Public Endpoint**: The unauthenticated DataTables search widget on `https://greenbook.nafdac.gov.ng/` performs ordinary HTTP GET requests with `Accept: application/json` and `X-Requested-With: XMLHttpRequest`:
  - `GET https://greenbook.nafdac.gov.ng/?draw=1&start=0&length=5&search[value]=<query>&columns[0][data]=product_name&columns[5][data]=NAFDAC`
- **Live Verification Test (`04-0411`)**: HTTP 200 `application/json` returning `recordsTotal: 9212`, `product_id`, `product_name`, `NAFDAC`, `strength`, `approval_date`, `expiry_date`, `status` (`Active` / `Ongoing Renewal` / etc.), `ingredient.ingredient_name`, `form.name`, `route.name`, `applicant.name`, `product_category.name`.
- **Limitations**:
  - Covers human medicines/biologicals/vaccines/medical devices/herbals/disinfectants listed in Green Book (not all foods/cosmetics/bottled water).
  - Returns `applicant` rather than a separate `manufacturer` field in the summary row (`manufacturer` may appear inside `product_description`).
  - No formal SLA or documented public REST contract; TrueLabel must apply conservative outbound rate limiting, caching (12h positive / 15m negative), bounded retries, and fail closed to `SOURCE_UNAVAILABLE` if HTML/403/5xx is returned.

### 2.2 NAFDAC iRIMS (`https://services.nafdac.gov.ng/`)
- **`robots.txt`**: Returns HTTP 200 (`User-agent: * Disallow:` — empty disallow list).
- **CAPTCHA / Auth**: Account registration/login forms on the portal use Google reCAPTCHA (`siteKey`), which TrueLabel **does not** touch or bypass. However, the public homepage **"Verify Product"** lookup operates without authentication or CAPTCHA.
- **Observed Public Endpoint**:
  - `GET https://services.nafdac.gov.ng/api/publicaccess/verifyProductRegistration?registration_no=<regNo>`
- **Live Verification Tests**:
  - `04-0411`: HTTP 200 `application/json` → `{"success":true,"status":"valid","message":"This product is registered with NAFDAC and its registration is valid.","data":{"registration_no":"04-0411","brand_name":"Emzor Paracetamol Tablet","common_name":"Emzor Paracetamol Tablet","dosage_form":"Tablet","holder":"Emzor Pharmaceutical Industries Limited","registration_date":null,"expiry_date":null}}`
  - `04-1234`: HTTP 200 `application/json` → `{"success":true,"status":"valid","data":{"registration_no":"04-1234","brand_name":"Medik 55 Tablet",...}}`
  - `ZZ-999999`: HTTP 200 `application/json` → `{"success":true,"status":"not_found","message":"No registered product was found..."}`
- **Limitations**:
  - Lookup supports `registration_no` only (no public unauthenticated product-name search endpoint).
  - `registration_date` and `expiry_date` are often `null` in the public `verifyProductRegistration` payload.

### 2.3 NAFDAC Public Safety Alerts (`https://nafdac.gov.ng/`)
- **`robots.txt`**: Returns HTTP 200 (`Disallow: /wp-admin/`, `Sitemap: https://nafdac.gov.ng/wp-sitemap.xml`).
- **Observed Public Endpoint**: Standard WordPress REST API endpoint for NAFDAC Recalls and Safety Alerts (Category `29`, 403 published notices):
  - `GET https://nafdac.gov.ng/wp-json/wp/v2/posts?categories=29&per_page=5&search=<query>&_fields=id,date,link,title,excerpt`
- **Safety Rule**: Matching a post by brand/product search is advisory unless deterministic matching confirms an exact batch number or exact affected-pack description in the alert notice.

### 2.4 GS1 Nigeria (`https://gs1ng.org/`)
- **`robots.txt`**: Returns HTTP 404; homepage forms include Google reCAPTCHA.
- **Public Verification Access**: **No public unauthenticated GTIN/serial verification API is exposed.**
- **Implementation**: Local GS1 Application Identifier parsing (`01`, `10`, `17`, `21`) and Modulo-10 GTIN check-digit validation run locally (`structure_valid`), while live remote traceability (`GS1_NIGERIA_API_KEY` + `GS1_NIGERIA_TRACEABILITY_URL`) explicitly reports `SOURCE_UNAVAILABLE` / `AUTHENTICITY_UNCONFIRMED` until official onboarding via `traceability@gs1ng.org` is completed.

### 2.5 NAFDAC MAS Providers & Brand-Owner Manufacturer Verification
- **Public Verification Access**: None of the 5 NAFDAC MAS vendors (PharmaSecure `38351`, Sproxil `38353`, Savanté `38120`, Kezzler/UBQ-t `20966`, mPedigree `1393`) or brand-owner APIs expose open public third-party authentication endpoints.
- **Implementation**: Adapters return `AUTHENTICITY_UNCONFIRMED` / `SOURCE_UNAVAILABLE` when commercial credentials are absent and surface non-misleading in-app SMS shortcode guidance without sending real PINs to speculative endpoints.

---

## 3. Summary Matrix of Access & Legal Limitations

| Source | Publicly Accessible Without Auth/CAPTCHA? | Method / Endpoint | Limitations & Required Partnerships |
|---|---|---|---|
| **NAFDAC Green Book** | Yes (ordinary HTTP GET) | `GET https://greenbook.nafdac.gov.ng/?...` (DataTables JSON) | Medicines/related categories only; unofficial public table contract; rate-limit & cache required |
| **NAFDAC iRIMS Verify** | Yes (ordinary HTTP GET) | `GET https://services.nafdac.gov.ng/api/publicaccess/verifyProductRegistration?registration_no=...` | NRN lookup only; dates may be `null`; full Developer API requires `irims.support@nafdac.gov.ng` |
| **NAFDAC Public Alerts** | Yes (WordPress REST JSON) | `GET https://nafdac.gov.ng/wp-json/wp/v2/posts?categories=29&search=...` | Unstructured prose notices; exact batch/pack matching required before Alert verdict |
| **GS1 Nigeria / Scan2Verify** | No (no public lookup API) | Requires `GS1_NIGERIA_TRACEABILITY_URL` + `GS1_NIGERIA_API_KEY` | Requires onboarding via `traceability@gs1ng.org`; local syntax check only without key |
| **MAS & Manufacturers** | No | Commercial partner credentials (`SPROXIL_*`, `MPEDIGREE_*`, `MANUFACTURER_VERIFICATION_*`) | Requires bilateral contracts with MAS vendors & brand owners |
