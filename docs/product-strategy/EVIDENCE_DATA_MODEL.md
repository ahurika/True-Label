# Evidence Data Model & Persistence Architecture

> **Document Role:** Assessment of Current Prisma Schema, Unified `EvidenceItem` Contract, Proposed Relational Entities, Caching/TTL Lifecycle & Non-Destructive Migration Strategy  
> **Phase B Boundary:** Design specification only — zero edits to `prisma/schema.prisma` or migrations in Phase B  
> **Cross-References:** [`EVIDENCE_TAXONOMY.md`](./EVIDENCE_TAXONOMY.md) · [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) · [`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md)

---

## 1. Factual Assessment of Current Schema & Storage (`prisma/schema.prisma`)

### 1.1 What Already Exists and Works Well
**[Verified Fact]** Inspection of `prisma/schema.prisma` (290 lines, 4 applied migrations) and `src/lib/` confirms strong foundational models:
- **`RegistrySource` & `RegistryRecord` (`lines 100–152`):** Already stores `applicant` separately from `manufacturer` (`lines 123–124`), `evidenceClassification`, `isProductionEligible`, `verifiedAt`, `verifiedBy`, `fieldProvenance` (`Json`), and scoped uniqueness on `@@unique([sourceId, category, registrationNumber])`.
- **`ReferenceProduct` (`lines 154–175`):** Supports brand/product/variant reference checklists linked optionally to `RegistryRecord`.
- **`Alert` (`lines 177–203`):** Stores `alertNumber`, `genuineBrands`, `affectedPackNames`, `batchNumbers`, `isSyntheticFixture`, `isProductionEligible`, `verifiedAt`, and `verifiedBy`.
- **`VerificationAudit` (`lines 272–290`):** Additive audit table recording `sourcesConsulted`, `matchingEvidence`, `mismatchDetails`, `registrationStatus`, `authenticityStatus`, and `cacheStatus`.
- **`ShareRecord`, `ExtractionLog`, `Event` (`lines 205–270`):** Clean privacy-safe schemas without user PII or image columns (`EventType` already includes `official_check_opened` and `official_result_entered` from migration `20261215181500`).

### 1.2 Critical Gaps Identified in Current Data Layer

| Gap ID | Location | Factual Defect / Limitation | Impact on Multi-Category Strategy |
|---|---|---|---|
| **`DM-GAP-01`** | `src/lib/server/share-store.ts` & `scan-store.ts` | Both `ShareRecord` and `EphemeralScan` use **in-memory Node `Map` objects** (`transientShareCache`, `transientScanCache`) instead of Neon `ShareRecord` and Upstash Redis! | On Vercel Serverless cold starts or multi-instance routing, 30-day share links and 30-minute scan sessions vanish prematurely. |
| **`DM-GAP-02`** | `prisma/schema.prisma:25–29` | Prisma `enum RegistryStatus` only allows `active \| inactive \| unknown` (missing `ongoing_renewal`), currently worked around via `fieldProvenance.portalStatus`. | Needs additive `ongoing_renewal` in DB enum (`DB-AMB-04` below evaluates whether `suspended`/`revoked` should wait for portal verification). |
| **`DM-GAP-03`** | `prisma/schema.prisma:42–53` | Prisma `enum Category` contains 10 NAFDAC-era values (splitting `cosmetic` + `toothpaste` and omitting `electronics`). | Pilot (`medicine`, `food`, `beverage`) needs zero `Category` changes; `electronics` representation is evaluated under `TD-02` (§3.2.8) for Wave 3. |
| **`DM-GAP-04`** | `src/lib/db/repository.ts:349` & `RegistryRecord` | Queries raw `registrationNumber` with `equals` (`mode: 'insensitive'`), lacking a canonical `normalizedIdentifier` column (`A1-7128` vs `A1 7128` vs `A17128`). | Causes false misses when spacing or hyphenation differs between seeded records and OCR input. |
| **`DM-GAP-05`** | `RegistryRecord` (`lines 117–152`) | Assumes every regulatory/product record is keyed by a single NAFDAC `registrationNumber` string and a single `Category`. | Cannot represent non-NAFDAC authorities (`SON MANCAP`, `NCC Type Approval`), GS1 GTIN master records, or manufacturer-enrolled SKU catalogues cleanly. |
| **`DM-GAP-06`** | `Alert` (`lines 177–203`) | Stores `batchNumbers` and `affectedPackNames` only—no `authority` (`NAFDAC` vs `FCCPC` vs `SON` vs `MANUFACTURER`) and no `affectedModelNumbers` / `serialRanges` for electronics recalls. | Limits safety intelligence to NAFDAC batch/pack alerts. |
| **`DM-GAP-07`** | Sync & Curation Lifecycle | Zero tables exist for `IngestionSyncRun` (tracking scheduled sync health/hashes) or `AlertIngestionStaging` (holding rawrecall bulletins prior to human batch sign-off). | Prevents safe semi-automated alert watching and scheduled registry mirroring. |

---

## 2. Unified `EvidenceItem` Domain Contract

**[Architectural Proposal]** Every observation, provider lookup, structural check, user-entered handoff, and safety match produced during a verification run is normalized into a single canonical TypeScript envelope (`EvidenceItem`) satisfying all 19 metadata dimensions required by `EVIDENCE_TAXONOMY.md`:

```typescript
export type EvidenceFamily =
  | 'regulatory'
  | 'product_identity'
  | 'packaging_label'
  | 'authentication'
  | 'safety_intelligence';

export type SourceClassification =
  | 'official_regulatory'
  | 'official_certification'
  | 'manufacturer_supplied'
  | 'authorised_distributor'
  | 'gs1_identifier_service'
  | 'independently_collected'
  | 'user_reported'
  | 'ai_extracted_or_inferred';

export type EvidenceRetrievalMethod =
  | 'local_verified_mirror'      // Indexed Neon PostgreSQL record
  | 'redis_verified_cache'       // Cached provider result within TTL
  | 'authorized_partner_api'     // Live signed API (e.g., GS1 API, OEM/MAS API)
  | 'deterministic_validator'    // Local Modulo-10 GTIN, date, or strength parser
  | 'consumer_portal_handoff'    // User-transcribed OfficialCheckInput
  | 'vision_ocr_observation'     // Gemini Vision / barcode camera read
  | 'manual_user_input';         // Consumer typed pack fields

export type EvidenceMatchOutcome =
  | 'positive_match'
  | 'negative_match'
  | 'no_record_found'
  | 'source_unavailable'
  | 'access_denied'
  | 'stale_data'
  | 'unsupported_query'
  | 'inconclusive_result';

export interface EvidenceItem<TNormalized = Record<string, unknown>> {
  /** 1. Unique deterministic or UUID identifier for this evidence item */
  evidenceId: string;
  /** 2. Parent verification run / scan session & optional canonical product link */
  verificationRef: {
    scanId?: string;
    auditId?: string;
    canonicalProductId?: string;
  };
  /** 3. One of the 5 canonical evidence families */
  evidenceFamily: EvidenceFamily;
  /** 4. Specific sub-type (e.g. 'nafdac_registration', 'son_mancap', 'gtin_ownership', 'medicine_strength', 'mas_pin_check', 'batch_recall') */
  evidenceType: string;
  /** 5. Source identity (registered provider/source ID + human-readable name + authority code) */
  sourceIdentity: {
    sourceId: string;
    sourceName: string;
    authorityOrOwner: string; // e.g., 'NAFDAC', 'SON', 'NCC', 'GS1 Nigeria', 'Elbe Pharma'
  };
  /** 6. Strict trust classification (Rank 1–8; AI/user never equals official) */
  sourceClassification: SourceClassification;
  /** 7. Canonical HTTPS URL or statutory citation reference */
  sourceUrl?: string;
  /** 8. How the evidence was obtained */
  retrievalMethod: EvidenceRetrievalMethod;
  /** 9. When TrueLabel retrieved or synced the underlying source record (ISO UTC) */
  retrievedAt: string;
  /** 10. When the physical packaging / user input was observed (ISO UTC) */
  observedAt: string;
  /** 11. When the source or index was last verified alive/current (ISO UTC) */
  lastCheckedAt: string;
  /** 12. Freshness & license validity metadata */
  freshness: {
    maxAgeDays: number;
    isStale: boolean;
    licenseValidFrom?: string;
    licenseValidUntil?: string;
    regulatoryStatus?: 'active' | 'ongoing_renewal' | 'expired' | 'inactive' | 'revoked' | 'unknown';
  };
  /** 13. Safely retained raw source reference (record ID + SHA-256 content hash; ZERO raw PINs or images) */
  rawSourceReference?: {
    externalRecordId?: string;
    payloadSha256?: string;
    fieldProvenance?: Record<string, string>;
  };
  /** 14. Structured, normalized domain payload */
  normalizedEvidence: TNormalized;
  /** 15. Deterministic evaluation outcome for this item */
  matchOutcome: EvidenceMatchOutcome;
  /** 16. Reliability & coverage metadata (kept separate from consumer verdict claims) */
  reliability: {
    sourceCoverage: 'complete' | 'partial' | 'item_specific' | 'none';
    isProductionEligible: boolean;
    ocrFieldConfidence?: number; // Present ONLY on ai_extracted_or_inferred items
    matcherRuleVersion: string;
  };
  /** 17. Explicit plain-language limitations of what this item cannot prove */
  limitations: string[];
  /** 18. Availability & structured failure semantics */
  availability: {
    state: 'available' | 'cached' | 'unavailable' | 'timeout' | 'not_configured';
    errorCode?: string;
    retryable?: boolean;
  };
  /** 19. Accountable human or cryptographic audit provenance */
  provenance: {
    evidenceClassification:
      | 'independently_verified_official'
      | 'verified_partner_record'
      | 'user_entered_official'
      | 'historical_official_record'
      | 'synthetic_test_fixture'
      | 'unverified_record';
    verifiedBy?: string;
    verifiedAt?: string;
    syncRunId?: string;
  };
}
```

### Hard Epistemic Enforcement Rules on `EvidenceItem`
1. **Source-Classification Ceiling:** Any item with `sourceClassification` in `['ai_extracted_or_inferred', 'user_reported']` is barred at the type/validator boundary from carrying `evidenceClassification: 'independently_verified_official'` or satisfying `D4 == item_authenticated`.
2. **PIN & PII Redaction Invariant:** `rawSourceReference` and `normalizedEvidence` pass through a mandatory sanitizer stripping `authenticationCode`, base64 image data, and raw phone numbers before Redis caching or `VerificationAudit` persistence.

---

## 3. Critical Schema Reconciliation & Simplified Additive Evolution (`PO-DEC-04`)

*Note: Zero Prisma schema edits or migrations are authorized in Phase B. All schema changes below remain subject to Phase D technical validation on an isolated Neon Preview branch.*

### 3.1 Critical Evaluation of the Six Previously Proposed New Tables

| Proposed Entity | Overlaps Existing Model? | Critical Assessment & Reconciliation Decision (`PO-DEC-04`) |
|---|---|---|
| **`CanonicalProduct`** | **Yes** — Duplicates `ReferenceProduct` (`prisma/schema.prisma:154–175`) and product identity columns on `RegistryRecord` (`lines 121–133`). | **DEFER TO PHASE F (Do Not Create in Phase D).** For the initial pilot and Waves 1–3, `RegistryRecord` + `ReferenceProduct` already model product identity and pack checklists without introducing a dual-read three-table synchronization hazard. Only needed in Phase F when B2B brand tenants enrol multi-identifier SKUs independent of statutory registries. |
| **`ProductIdentifier`** | **Yes** — Duplicates `RegistryRecord` (`registrationNumber`, `status`, `registeredUntil`, `sourceId`) for statutory/certification checks. | **DEFER TO PHASE F.** Extending `RegistryRecord` additively with `normalizedRegistrationNumber`, `authority`, and `identifierScheme` handles NAFDAC NRNs, SON MANCAP IDs, NCC Type Approval IDs, and curated GTIN records inside one provenance-gated table. |
| **`AlertAffectedTarget`** | **Yes** — Redundant with `Alert`'s native PostgreSQL string arrays (`batchNumbers`, `affectedPackNames`, `genuineBrands`). | **REJECT / REMOVE.** Previously appeared only in the Mermaid diagram and contradicted prose. Additive array columns (`affectedGtins`, `affectedModelNumbers`) on `Alert` are simpler, indexable via PostgreSQL GIN indexes, and require zero joins. |
| **`VerificationEvidenceSnapshot`** | **Yes** — Duplicates `VerificationAudit.matchingEvidence Json?` (`prisma/schema.prisma:279`) and `sourcesConsulted Json` (`line 277`). | **REJECT / REMOVE.** Storing sanitized `EvidenceItem[]` JSON inside `VerificationAudit.matchingEvidence` satisfies auditability with zero extra tables or write amplification. |
| **`IngestionSyncRun`** | **No** (no sync-tracking table exists), **but premature today.** | **DEFER UNTIL WRITTEN SYNC PERMISSION EXISTS (`EP-01`/`EP-02`).** While `NAFDAC_LIVE_LOOKUP = false` and pilot data uses versioned human-audited seeds (`PO-DEC-07`), an automated sync-run table has no caller. Add only when an authorized scheduled sync worker is approved. |
| **`AlertIngestionStaging`** | **No**, **but premature today.** | **DEFER UNTIL AUTOMATED FEED WATCHING IS PERMITTED (`EP-03`).** Pilot recall curation uses direct two-person human review (`PO-DEC-07`) rather than automated WordPress scraping. |

---

### 3.2 Read-Only Database Compatibility Review (`PO-DEC-04` Items 1–8)

1. **Existing Database Enum & Model Constraints (`prisma/schema.prisma` — Verified Fact):**
   - `enum RegistryStatus` (`lines 25–29`): `active` | `inactive` | `unknown` (**`ongoing_renewal` is absent in PostgreSQL**).
   - `enum Category` (`lines 42–53`): `medicine` | `device` | `herbal` | `food` | `beverage` | `water` | `cosmetic` | `toothpaste` | `household` | `other` (`10` values; **`electronics` is absent**; referenced on `RegistrySource.category`, `RegistryRecord.category`, `ReferenceProduct.category`, `Alert.category?`, and `Event.category?`).
   - `enum Verdict` (`lines 55–60`): `alert` | `number_problem` | `could_not_confirm` | `registered_matches` (referenced by **non-nullable** `ShareRecord.verdict` at `line 209` and nullable `Event.verdict` at `line 261`).
   - `RegistrySource` (`lines 100–115`) & `RegistryRecord` (`lines 117–152`): `RegistrySource` enforces `@@unique([name, category])` with non-nullable `category`; `RegistryRecord` enforces non-nullable `registrationNumber` and `@@unique([sourceId, category, registrationNumber])`.
   - `Alert` (`lines 177–203`): Enforces global `@unique` on `alertNumber` (`line 179`), which would collide across agencies if future non-NAFDAC authorities (`FCCPC`, `SON`, or Phase F brand recalls) use overlapping notice numbering (`TD-04`).
   - `VerificationAudit` (`lines 272–290`): Uses plain `String` columns (`registrationStatus`, `authenticityStatus`, `overallState`), avoiding Postgres enum constraints.
2. **Existing Domain-Level Status & Outcome Types (`src/domain/` — Verified Fact):**
   - `src/domain/types.ts:48` (`RegistryStatus`): `'active' | 'ongoing_renewal' | 'inactive' | 'unknown'`.
   - `src/domain/types.ts:23–40` (`VerdictCode`): `ConsumerVerdictCode` (`authentication_confirmed | registration_verified | safety_alert | suspicious_discrepancy | could_not_verify | service_unavailable`) + `LegacyVerdictCodeV4` (`alert_match | registration_discrepancy | could_not_confirm | registry_match`).
   - `src/domain/verification/types.ts:6–21` (audit states): `RegistryVerificationState` (`REGISTERED | REGISTRATION_MISMATCH | NOT_FOUND | EXPIRED_REGISTRATION | SOURCE_UNAVAILABLE | INSUFFICIENT_INFORMATION`) + `AuthenticityVerificationState` (`AUTHENTICITY_CONFIRMED | AUTHENTICITY_UNCONFIRMED | SUSPICIOUS`).
3. **Exact Legacy-to-New Mappings & Ambiguous Mappings Requiring Explicit Approval (`DB-AMB-01`..`DB-AMB-04`):**
   - **Unambiguous Read Mappings (Legacy DB → Reconciled Model):**
     - Legacy `ShareRecord.verdict = 'registered_matches'` → **`Records match — pack not authenticated` (`documentary_match`)** (**never** `Verified`, because zero `Family D` live authentication APIs existed when legacy rows were created).
     - Legacy `ShareRecord.verdict = 'number_problem'` → **`Discrepancy detected` (`discrepancy_detected`)** (exact field conflict recomputed from `confirmedInputs`).
     - Legacy `ShareRecord.verdict = 'could_not_confirm'` → **`Unable to verify` (`unable_to_verify`)**.
   - **Ambiguous Mappings Flagged for Explicit Phase D.1 Approval:**
     - **`DB-AMB-01` (`ShareRecord.verdict` Single-Column Collapse Under Active `Safety alert`):** Legacy `verdict = 'alert'` collapses the safety plane and primary outcome into one column. Under `PO-DEC-01` + `PO-DEC-02`, a product can have `D5 = active_safety_alert` **and** `D1–D4 = Verified` (or `Records match`). **Proposed resolution requiring Phase D.1 sign-off (`TD-01`):** Extend `enum Verdict` additively with `item_verified`, `documentary_match`, `discrepancy_detected`, and `unable_to_verify` to store the 4-state **primary outcome** in `ShareRecord.verdict`, and store the 3-state independent safety plane in additive `ShareRecord.safetyAlertState String?` (plus `verdictPayload Json?`), while deterministic server recomputation upgrades legacy `verdict = 'alert'` shares on read.
     - **`DB-AMB-02` (`Verified` vs. `registered_matches` Write Collision):** Writing `Verified` (`item_verified`) into legacy `registered_matches` without extending `enum Verdict` would conflate physically authenticated items with unauthenticated documentary matches. Additive `item_verified` enum literal is mandatory before any `Family D` API is enabled.
     - **`DB-AMB-03` (`service_unavailable` vs. `could_not_verify` Telemetry Distinction):** Mapping both domain codes into primary outcome `Unable to verify` is lossy unless `ShareRecord.reasonCodes` and `Event` telemetry preserve `SOURCE_UNAVAILABLE` separately from `PARTIAL_COVERAGE_MISS`.
     - **`DB-AMB-04` (`RegistryStatus` Time-Elapsed Expiry vs. Explicit Enum Literals):** Today, expired records in `RegistryRecord` store `status = 'active'` with past `registeredUntil` (`isExpired` computed at runtime), while cancelled records store `status = 'inactive'`. `ongoing_renewal` (empirically verified on Greenbook `B4-0953`) is a confirmed additive `RegistryStatus` literal, whereas adding `expired`, `suspended`, or `revoked` to `enum RegistryStatus` requires Phase D.1 confirmation (`TD-03`) so computed date expiry and stored status literals never diverge.
4. **Architectural Evaluation: Does `electronics` Belong in `enum Category` or Should It Be Represented Differently? (`TD-02`):**
   - **Finding:** All three Initial Pilot categories (`medicine`, `food`, `beverage`) **already exist** in `enum Category` (`prisma/schema.prisma:42–53`). Because PostgreSQL **cannot drop or rename enum values** once added (`ALTER TYPE ... DROP VALUE` does not exist), and because `electronics` actually spans two distinct regulatory regimes (`NCC Type Approval` for radio/telecom devices vs. `SON MANCAP/PAM` only for passive electrical accessories — `UM-03`), **adding `electronics` to `enum Category` in Phase D.1 (pre-pilot) is premature and unnecessary**.
   - **Options Held for Wave 3 (`Phase E.3`) Technical Validation (`TD-02`):**
     - *Option A (`enum Category` + `subCategory String?`):* Add `electronics` to `enum Category` at Wave 3 entry so `Alert`, `ReferenceProduct`, and `Event` retain single-enum type safety, paired with nullable `subCategory String?` (`'telecom_radio'`, `'passive_electrical'`, `'household_biocide'`, `'water_sachet'`).
     - *Option B (Data-Driven `CategoryProfile` Lookup Table / `categoryCode String`):* Introduce a relational `CategoryProfile` reference table keyed by `code String` so future Wave 3–4 categories and subtypes require zero PostgreSQL enum DDL.
     - *Phase B.2.1 Decision:* **Defer `electronics` schema addition out of Phase D.1**; validate Option A vs. Option B during Wave 3 preparation after `Track C.1` SON/NCC research (`RG-03`) completes.
5. **Existing Records Affected:**
   - Existing `RegistryRecord` rows (`prisma/seed.ts` rows are all `isProductionEligible: false` today), `Alert` rows, `ShareRecord` rows, and `Event` rows experience **zero invalidation** because all legacy enum literals and columns remain intact.
6. **Expand-and-Contract Migration Considerations (`Phase D.1` Scope):**
   - Execute `ALTER TYPE` via `DIRECT_URL` (unpooled Neon connection, avoiding PgBouncer transaction-mode restrictions).
   - **Pilot Expand Step (Phase D.1):** Add `ongoing_renewal` to `enum RegistryStatus`; extend `enum Verdict` additively (`item_verified`, `documentary_match`, `discrepancy_detected`, `unable_to_verify`) subject to `TD-01` sign-off; add nullable/defaulted columns on `RegistryRecord` (`normalizedRegistrationNumber String?`, `authority String @default("NAFDAC")`, `identifierScheme String @default("NAFDAC_NRN")`, `changeHistory Json?`), `Alert` (`authority String @default("NAFDAC")`, `alertStatus String @default("active")`, `severity String?`, `isProductWideRecall Boolean @default(false)`, `affectedGtins String[] @default([])`, `affectedModelNumbers String[] @default([])` — keeping `alertNumber` prefixed by authority before Wave 3 per `TD-04`), and `ShareRecord` (`safetyAlertState String?`, `verdictPayload Json?`).
7. **Rollback Considerations:**
   - Because PostgreSQL cannot drop enum values, rollbacks are **application-only forward-safe rollbacks**: reverting a Vercel deployment continues reading and writing legacy columns/literals without database rollback DDL.

```mermaid
erDiagram
    RegistrySource ||--o{ RegistryRecord : "governs provenance & coverage"
    RegistryRecord ||--o{ ReferenceProduct : "optional pack checklists"

    RegistryRecord {
        string id PK
        string registrationNumber
        string normalizedRegistrationNumber "Additive indexed lookup key"
        string authority "Additive default NAFDAC"
        string identifierScheme "Additive default NAFDAC_NRN"
        enum category "Existing 10 preserved for pilot (electronics deferred to Wave 3 TD-02)"
        enum status "Existing 3 + additive ongoing_renewal"
        string manufacturer "Physical maker"
        string applicant "Local MAH / Applicant"
        boolean isProductionEligible
        string verifiedBy
        datetime verifiedAt
        json fieldProvenance
        json changeHistory "Additive audit trail (PO-DEC-07)"
    }

    Alert {
        string id PK
        string alertNumber UK
        string authority "Additive default NAFDAC (scope UK before Wave 3 TD-04)"
        string alertStatus "Additive active | withdrawn | expired | superseded"
        boolean isProductWideRecall "Additive batch vs product-wide specificity"
        string_array batchNumbers
        string_array affectedPackNames
        string_array affectedGtins "Additive"
        string_array affectedModelNumbers "Additive"
        boolean isProductionEligible
    }

    ShareRecord {
        string id PK
        string tokenHash UK "SHA-256 of 24-byte random token"
        enum verdict "Extended additively for 4-outcome model (TD-01)"
        string safetyAlertState "Additive 3-state independent safety plane"
        json confirmedInputs
        json verdictPayload "Additive recomputed structured snapshot"
        datetime expiresAt "30-day product default TTL"
    }
```

---

## 3.3 Two-Person Human-Audited Seed Governance (`PO-DEC-03` & `PO-DEC-07`)

*Note: Zero seed records are created or modified in Phase B.*

Before the narrowed initial pilot (`medicine`, `food`, bottled/canned `beverage`) launches, **150–250 high-frequency records** must be curated under strict human governance:

1. **Nine Mandatory Attributes per Record:**
   - (1) Identifiable authoritative source (`NAFDAC Greenbook` or `NAFDAC NAPAMS` linked via `RegistrySource`); (2) Specific `sourceUrl` or documented official lookup reference; (3) `retrievedAt` timestamp; (4) `verifiedAt` review timestamp; (5) Accountable `verifiedBy` reviewer reference (rejecting placeholders per `DISALLOWED_REVIEWERS`); (6) Explicit `status` (`active` / `ongoing_renewal` / `inactive`) and `isProductionEligible` boolean; (7) Field-level evidence supporting mapped product identity (`productName`, `brand`, `manufacturer` vs `applicant`, clinical `strength`/`dosageForm` where applicable); (8) Update & `90-day` freshness/expiry policy (`registeredUntil`); and (9) Structured `changeHistory` array logging every creation, refresh, correction, or retraction event.
2. **Mandatory Two-Person Review Gate (Zero Auto-Promotion):**
   - **Role 1 (`Curator`):** Retrieves official record manually from Greenbook/NAPAMS, transcribes verbatim attributes, captures field provenance, and commits record in staging state (`isProductionEligible: false`, `evidenceClassification: 'unverified_record'`).
   - **Role 2 (`Independent Verifier`, where `verifierId !== curatorId`):** Independently re-verifies the identifier and every identity/strength/status field against the official source. Only upon second-person sign-off is `evidenceClassification` set to `'independently_verified_official'` and `isProductionEligible: true`. Uncertain or incomplete records remain `false` permanently.
3. **Lifecycle Management (Refresh, Correction, Staleness & Removal):**
   - **Staleness (`> 90 days` since `lastVerifiedAt`):** Automatically flagged stale at runtime by `validateEvidenceFreshness()` (downgrading positive claims to `Unable to verify` with stale disclosure; never auto-advancing dates).
   - **Refresh:** Two-person re-check against official register updates `lastVerifiedAt` and appends a `refreshed` entry to `changeHistory`.
   - **Correction / License Expiry:** Appends `corrected` or `status_updated` entry to `changeHistory` with reason and reviewer ID, immediately invalidating the Redis key (`tl:verify:*`).
   - **Removal / Retraction:** Records found erroneous are **soft-retracted** (`isProductionEligible: false`, `changeHistory` reason logged) rather than hard-deleted so historical `VerificationAudit` references remain traceable.

---

## 4. Persistent State Architecture & Retention Policy Justification (`PO-DEC-09` & `Safeguard C`)

Phase B.1 identified that `src/lib/server/scan-store.ts` (`transientScanCache`) and `src/lib/server/share-store.ts` (`transientShareCache`) currently use **in-memory Node `Map`s**, and `src/app/api/` currently contains **zero scheduled cleanup/cron routes**. Replacing volatile `Map`s with **Upstash Redis** (short-lived state & operational caches) and **Neon PostgreSQL** (durable share receipts, audit logs, and reference records) is a **Priority 1 reliability requirement** for Phase D.2.

> **Important Legal & Epistemic Notice:** None of the three retention durations below are externally mandated statutory durations under Nigerian law. Two (`30 minutes` and `30 days`) are **approved internal product & privacy-minimization defaults** (`AGENTS.md` §9.3–9.4, `docs/PRD.md` §15.4), while the third (`90 days` operational audit/analytics retention) is explicitly a **proposed operational default pending formal legal/privacy approval (`POL-01`, `docs/PRD.md` §15.4 & Gate `G-07`)**.

### 4.1 Complete Seven-Dimension Retention Policy Assessment

| Evaluation Dimension | **1. `30-Minute` Redis Scan-State TTL** (`tl:scan:{scanId}` in Upstash Redis) | **2. `30-Day` Share-Record Retention** (`ShareRecord` in Neon PostgreSQL) | **3. `90-Day` Verification Audit Retention** (`VerificationAudit` / `Event` / `ExtractionLog` in Neon PostgreSQL) |
|---|---|---|---|
| **1. Policy & Validation Status** | **Approved internal product engineering default** (`AGENTS.md` §9.3, `PRD.md` §15.4 *"Maximum 30 minutes"*), subject to Gate `G-07` privacy notice review. *Not a statutory mandate.* | **Approved internal product engineering default** (`AGENTS.md` §9.4, `PRD.md` §15.4 *"30 days"*), subject to Gate `G-07` privacy notice review. *Not a statutory mandate.* | **Proposed operational default — PENDING policy & legal approval (`POL-01`, `PRD.md` §15.4 *"Proposed 90-day operational window, subject to legal review"*).** *Not a finalized legal requirement.* |
| **2. Purpose** | Bridges active single-session shopping/pharmacy steps (OCR extraction -> category/date disambiguation or field edit -> verification) across stateless Vercel serverless function instances without creating permanent user scan histories. | Enables a shopper or caregiver to share a read-only verification receipt (`/shares/[token]`) via WhatsApp/SMS with family members or a pharmacist without accounts or re-sending images. | Supports post-incident forensic debugging, provider latency/outage monitoring, false-positive/recall-matching QA investigation, and provenance accountability. |
| **3. Data Stored** | Random `scanId` (`scan_<uuid>`), timestamps, workflow `status`, structured pack text attributes, user-confirmed inputs, and computed result. **Excludes:** photos (`0s`), raw scratch PINs (`[PROTECTED_PIN]`), user identity. *(Note `TD-05`: `scan-store.ts:27` currently types `rawTextExcerpt?: string`; Phase D.2 must strip `rawTextExcerpt` before Redis persistence per `AGENTS.md` §9.6.)* | `id`, `tokenHash` (`SHA-256` of 24-byte random token; **raw token never stored**), sanitized `confirmedInputs` (plus optional `OfficialCheckInput` & `enteredAt` per `DR-002`), `verdict`, additive `safetyAlertState` & `verdictPayload`, `reasonCodes`, `flags`, `alertEvidence`, `engineVersion`, `sourceDataAsOf`, `createdAt`, `expiresAt`. **Excludes:** photos, raw PINs, IP/phone/user PII. | `scanId?`, `productIdentifiers` (NRN, batch, boolean `"[PARSED_BARCODE_PRESENT]"` / `"[SERIAL_PRESENT]"` markers in `audit-repository.ts:44–45`), `extractedAttributes`, `sourcesConsulted`, `sourceResponseStatus`, sanitized `matchingEvidence`, `mismatchDetails`, status strings, `cacheStatus`, `verifiedAt`. **Excludes:** photos, raw PINs, user-entered `OfficialCheckInput` free text (`DR-002`), raw IPs/phones. |
| **4. Security Implications** | Caps transient exposure of active check payloads on shared cloud memory to 30 minutes; 128-bit UUID prevents ID guessing; Upstash TLS + server-only REST token prevents browser direct access. | Storing only `SHA-256(token)` (`192-bit` entropy) prevents share-URL enumeration even from a DB read leak; `robots: noindex, nofollow` prevents search indexing. Anyone holding the bearer link within 30 days can view the receipt (disclosed to user). | Write-only from online app (zero public read API); however, long-lived retention would accumulate product/batch scan patterns and DB volume, requiring RBAC DB access control and bounded retention. |
| **5. Expiry Behavior** | Native Redis key TTL (`SET ... EX 1800`). At `1800s`, key vanishes atomically; subsequent `/api/scans/[id]` requests receive `HTTP 404` (*"Scan session expired"*). | Dual gate: (a) Read query enforces `WHERE tokenHash = $1 AND expiresAt > NOW()` so expired links fail immediately (`HTTP 404` API / *"Shared result expired"* UI) even before cron runs; (b) Daily purge job removes expired rows. | Write-only rows older than the approved retention window (`verifiedAt < NOW() - INTERVAL '90 days'`, once `POL-01` is confirmed) become eligible for automated batch purge. |
| **6. Deletion Behavior** | Automatic Redis memory eviction at `<= 30m`, plus immediate `DEL tl:scan:{id}` when `deleteScanRecord()` runs on user reset. | Hard SQL `DELETE FROM "ShareRecord" WHERE "expiresAt" <= NOW()` via authenticated daily Vercel Cron *(must be implemented in Phase D.2; no `/api/cron` route exists today)*. No user-initiated early revocation token exists in v1. | Bounded batch hard `DELETE` via authenticated daily Vercel Cron *(must be implemented in Phase D.2 once `POL-01` retention window is approved; no purge job exists today)*. |
| **7. Recovery Implications** | **Non-recoverable by design** if Redis evicts or flushes. Active browser tab retains current form inputs in `sessionStorage` so verification can re-run statelessly via `POST /api/verify` without re-photographing unless the tab closed. | Survives Vercel cold starts once stored in Neon. After 30-day hard `DELETE`, share URL is permanently unrecoverable *(note: Neon WAL/PITR backups retain deleted DB blocks for the configured Neon PITR window, typically 1–7 days, which must be disclosed in internal privacy ops)*. | Non-blocking write (`audit-repository.ts:72` fails open for audit logging only so DB audit hiccups never block consumer checks). Once purged (plus Neon PITR window), individual audit rows cannot be reconstructed. |

### 4.2 Upstash Redis vs. Neon PostgreSQL Operational Failure Behavior
- **Upstash Redis Unreachable:** Rate-limiter and read-through cache degrade gracefully; scan/verification falls back to stateless `POST /api/verify` using the client tab's `sessionStorage` fields. Refuses unverified positive claims if primary data sources also fail, and never crashes with HTTP 500.
- **Neon PostgreSQL Unreachable:**
  - During `POST /api/verify`: Local `D1` registry and `D5` safety queries return `source_unavailable` -> primary outcome resolves to `Unable to verify` (`SOURCE_UNAVAILABLE_OR_STALE`) + explicit `Safety check unavailable` banner + retry & verified `OfficialCheckCard` handoff.
  - During `POST /api/shares`: Returns clean `HTTP 503` (`retryable: true`, *"Could not create a share link right now"*) — **never** silently falls back to a deceptive volatile in-memory share link in production.

---

## 5. Non-Destructive Migration & Backward-Compatibility Rules

When Phase D implements these schema changes, engineers must follow the repository's **Expand-and-Contract** discipline (`.agents/rules/data-and-prisma.md`):
1. **Additive-Only DDL:** Zero `DROP TABLE`, zero `DROP COLUMN`, and zero destructive column type rewrites on `RegistryRecord`, `RegistrySource`, `Alert`, `ShareRecord`, `Event`, or `VerificationAudit`.
2. **Nullable / Defaulted New Columns:** All new columns (`normalizedRegistrationNumber`, `Alert.authority`, `ShareRecord.safetyAlertState`, `ShareRecord.verdictPayload`) must be nullable or carry safe server defaults so rolling Vercel deployments experience zero downtime.
3. **Dual-Read Field Compatibility:** `mapDbRegistryRecordToEvidence` continues reading `ongoing_renewal` from **both** `RegistryRecord.status` and `fieldProvenance.portalStatus`, and `GET /api/shares/[token]` continues recomputing legacy 4-enum `ShareRecord` rows seamlessly alongside newly extended rows.
4. **Explicit Production Gate:** No migration may run against the Production Neon branch without passing isolated Neon Preview branch verification and explicit Product Owner sign-off (`ENGINEERING_ROADMAP.md` Phase D.1 Exit Gate).
