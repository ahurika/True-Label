# Workstream C — Target Implementation Architecture

> **Architectural Stance:** Incremental Evolution of Existing Next.js 15 Modular Monolith (Zero Microservice Split, Zero Framework Rewrite)  
> **Cross-References:** [`CURRENT_IMPLEMENTATION_AUDIT.md`](./CURRENT_IMPLEMENTATION_AUDIT.md) · [`VERIFICATION_ENGINE_PLAN.md`](./VERIFICATION_ENGINE_PLAN.md) · [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md)

---

## 1. Why the Existing Modular Monolith Is Preserved

Empirical audit of the codebase (`CURRENT_IMPLEMENTATION_AUDIT.md`) confirms that TrueLabel's pure TypeScript domain core (`src/domain/`), Next.js 15 App Router pages/handlers (`src/app/`), Prisma/Neon serverless adapter (`src/lib/db/`), and Upstash Redis REST client (`src/lib/server/verification-cache.ts`) compile to `103–137 KB` First Load JS and execute in-process domain decisions in `< 5 ms`.

Splitting into separate backend microservices would add network serialization latency, double deployment complexity, and require separate authentication plumbing without solving any current bottleneck. Instead, TrueLabel evolves cleanly in place by **tightening module boundaries across 12 well-defined responsibilities** inside `src/`.

```mermaid
flowchart TD
    subgraph UX["1. Consumer Experience & 2. Intake (src/app/ & src/components/)"]
        ScanUI["/scan/capture & /scan/reading (PackCamera <500KB + BarcodeDetector)"]
        ManualUI["/review/enter (Single-CTA Adaptive Form)"]
        ResultUI["/result (Safety Banner + 4 Outcomes + Inline Category Switcher + What We Checked)"]
        ShareReportUI["/shares/[token] & /report (officialSources.ts Only)"]
    end

    subgraph IntakeOCR["3. OCR & Pack Parsing (src/lib/ocr/)"]
        GeminiSvc["gemini-extractor.ts (Rate-Limited, Spend-Capped, Zero Image Persistence)"]
        Parser["pack-parser.ts (Strict Schema + Non-Product Gate; No \\bml\\b Bug)"]
    end

    subgraph CoreDomain["Pure Deterministic Domain Core (src/domain/ — Zero HTTP / React / Prisma Imports)"]
        ClassEng["4. Category Classification (src/domain/classification/)"]
        IdEng["5. Product Identity & Strength Resolution (identity-matching.ts + strength-matching.ts)"]
        NormEng["7. Evidence Normalization (src/domain/evidence/normalizer.ts)"]
        DecEng["8. Verification Decision Engine (src/domain/decision/evaluate-primary.ts)"]
        SafeEng["9. Independent Safety Intelligence (src/domain/alert-matching.ts)"]
    end

    subgraph Orchestration["6. Provider Orchestration & Adapters (src/domain/providers/)"]
        Orch["VerificationOrchestrator (Single Unified Verification Entrypoint)"]
        Adapters["StatutoryRegistry | GS1Parser | MASGuide | SafetyAlerts | OfficialHandoff | (Dormant Greenbook/iRIMS/OEM)"]
    end

    subgraph Infra["10. Persistence/Cache · 11. Share/Audit · 12. Monitoring (src/lib/)"]
        Redis[("Upstash Redis: Rate Limits, Spend Counter, 30m Scan State, Read Cache (0s PINs)")]
        Neon[("Neon PostgreSQL: RegistryRecord, Alert, 30d ShareRecord, ExtractionLog, Event, VerificationAudit")]
    end

    ScanUI --> GeminiSvc --> Parser --> Orch
    ManualUI --> Orch
    ResultUI <-->|"POST /api/verify"| Orch
    Orch --> ClassEng & Adapters
    Adapters <--> Redis & Neon
    Adapters --> NormEng
    NormEng --> IdEng --> DecEng
    NormEng --> SafeEng
    DecEng & SafeEng --> ResultUI
    ShareReportUI <--> Neon
```

---

## 2. Twelve Architectural Domains & Exact Repository Mapping

No duplicate services are created; every responsibility maps onto existing files or targeted additions inside `src/`:

| # | Architectural Domain | Mapped Repository Modules (`Existing` vs `Planned Evolution`) | Core Responsibilities & Hard Boundaries |
|---|---|---|---|
| **1** | **Consumer Experience** | *Existing:* `src/app/page.tsx`, `src/app/result/page.tsx`, `src/components/verdict/*`, `design-system/*`<br>*Planned:* `SafetyPlaneBanner.tsx`, `WhatWeCheckedCard.tsx`, `CategoryAttributionBar.tsx` | Renders two entry doors, 3-state safety plane, 4 visually distinct primary outcomes (`VerdictSlip`), inline category switcher, `OfficialCheckCard`, and `en`/`pcm` copy. **Boundary:** Zero client-side verdict calculation. |
| **2** | **Scan & Manual-Entry Intake** | *Existing:* `src/app/scan/capture/page.tsx`, `src/app/scan/reading/page.tsx`, `src/app/review/enter/page.tsx`, `src/components/camera/PackCamera.tsx`, `src/lib/session/pack-store.ts` | Client `< 500 KB` JPEG compression, passive 1D/DataMatrix barcode decode, adaptive manual entry (accepting NRN, barcode, or product name), and tab-scoped `sessionStorage` recovery state. **Boundary:** Never copies `brandName` into missing `productName` (`GAP-P0-05`). |
| **3** | **OCR & Pack Parsing** | *Existing:* `src/app/api/scans/route.ts`, `src/app/api/extract/route.ts`, `src/lib/ocr/pack-parser.ts`<br>*Planned:* `src/lib/ocr/gemini-extractor.ts` (shared service) | Consolidates duplicate Gemini Vision calls; enforces `10/min` IP rate limit, `4 MB` payload cap, daily USD spend circuit breaker, `isProductPackaging` / `isReadable` checks, prompt-injection isolation, immediate memory discard of image buffers, and `ExtractionLog` telemetry. |
| **4** | **Category Classification** | *Planned:* `src/domain/classification/category-classifier.ts`, `src/domain/classification/category-profiles.ts` | Implements 4-tier deterministic precedence (`PO-DEC-05`: 1. Reliable DB match → 2. Statutory identifier syntax & context → 3. User-confirmed category → 4. AI suggestion), canonical 8-parent / 11-granular taxonomy, pilot-scope flag (`isInInitialPilot`), and `categoryConfirmationRequired` ambiguity detection. |
| **5** | **Product Identity Resolution** | *Existing:* `src/domain/identity-matching.ts`, `src/domain/strength-matching.ts`, `src/domain/normalization.ts` | Tri-state matching (`matched` / `mismatched` / `not_provided`), `applicant` vs. `manufacturer` separation, lookalike edit-distance warning (`LOOKALIKE_NAME`), unit-aware pharmaceutical strength comparison (`mg` != `mcg`, multi-component ratios), and NRN/GTIN canonicalization. |
| **6** | **Evidence Provider Adapters** | *Existing:* `src/domain/providers/*` (7 adapters)<br>*Planned:* Implement `IUnifiedEvidenceProvider` metadata & 8-state result wrapper (`contracts.ts`) | Bounded, independent data retrieval across local Neon statutory records, local GS1 syntax/check-digit parser, MAS SMS detector, Neon safety alerts, and `OfficialCheckInput` evaluator (keeping Greenbook/iRIMS locked behind `NAFDAC_LIVE_LOOKUP = false`). |
| **7** | **Evidence Normalization** | *Planned:* `src/domain/evidence/normalizer.ts` (evolves `src/domain/verification/result-mapper.ts`) | Converts heterogeneous provider outputs into canonical `NormalizedEvidenceItem[]`, enforcing `SourceClassification` ceilings (AI and `user_reported` can never become `independently_verified_official`), `[PROTECTED_PIN]` scrubbing, and 8-state availability separation. |
| **8** | **Verification Decision Engine** | *Existing:* `src/domain/verdict-engine.ts`, `src/domain/date-validation.ts`, `src/domain/record-completeness.ts`<br>*Planned:* Modularize primary 4-outcome evaluator (`src/domain/decision/`) while preserving `evaluateVerdict` compatibility shim | Evaluates `D1` (Regulatory), `D2` (Identity), `D3` (Packaging/Expiry/Strength), and `D4` (Item Auth) using category `DimensionApplicability` (`Required` / `Optional` / `Not applicable` / `Unknown` / `Unavailable`) to select `Verified`, `Records match — pack not authenticated`, `Discrepancy detected`, or `Unable to verify`. **Zero AI, zero network I/O.** |
| **9** | **Safety Intelligence** | *Existing:* `src/domain/alert-matching.ts`, `src/domain/alert-provenance.ts`, `src/domain/providers/safety-alert-provider.ts` | Evaluates `D5` independently across 7 matching criteria (`PO-DEC-02` & pending `PO-DEC-06`) into 3 explicit states: `active_safety_alert`, `no_matching_alert_in_checked_index`, or `safety_source_unavailable` / `safety_check_inconclusive`. |
| **10** | **Persistence & Caching** | *Existing:* `src/lib/db/index.ts`, `src/lib/db/repository.ts`, `src/lib/server/verification-cache.ts`, `src/lib/server/scan-store.ts`<br>*Planned:* Redis-backed `scan-store.ts` | Neon pooled serverless Prisma queries (`normalizedRegistrationNumber` indexed lookup, `findAlertMatchDetailed` fail-closed error reporting) and Upstash Redis (`30m` scan state without `rawTextExcerpt`, sliding rate limits, `12h`/`15m`/`1h` read caches, **`0s` never-cache on PIN/serial checks**). |
| **11** | **Share & Audit Functionality** | *Existing:* `src/lib/server/share-store.ts`, `src/lib/db/audit-repository.ts`, `src/app/api/shares/**`, `src/app/report/page.tsx`<br>*Planned:* Neon-backed `share-store.ts`, `src/app/api/cron/cleanup/route.ts` | `SHA-256` hashed 30-day Neon `ShareRecord` storage with deterministic server recomputation on `POST` and `GET`, sanitized `VerificationAudit` logging, authenticated daily TTL purge cron, and `/report` sourced strictly from verified `officialSources.ts` entries. |
| **12** | **Operational Monitoring** | *Existing:* `src/app/api/events/route.ts`, `prisma/schema.prisma` (`Event`, `ExtractionLog`)<br>*Planned:* `src/lib/monitoring/logger.ts` | PII/PIN/OCR-redacted structured logging, `ExtractionLog` latency/outcome tracking, Gemini daily spend circuit-breaker alerts (`80%` warning / `100%` trip), and provider outage counters (`source_unavailable`, `access_denied`). |

---

## 3. Common Provider Contract (`IUnifiedEvidenceProvider`)

Every provider in `src/domain/providers/` will implement (or wrap via an adapter base class) a single declarative contract in `src/domain/providers/contracts.ts` so the orchestrator and decision engine never rely on provider-specific `if/else` branching:

```typescript
export type IdentifierScheme =
  | 'NAFDAC_NRN'
  | 'GS1_GTIN'
  | 'GS1_DATAMATRIX'
  | 'MAS_SCRATCH_PIN'
  | 'MANUFACTURER_SERIAL'
  | 'SON_MANCAP'
  | 'SON_PAM'
  | 'NCC_TYPE_APPROVAL'
  | 'PRODUCT_NAME_QUERY';

export type SourceReadinessLevel =
  | 'implemented_and_usable'                 // Level 1
  | 'external_consumer_handoff'              // Level 2
  | 'requires_permission_or_agreement'       // Level 3
  | 'research_and_validation_required'       // Level 4
  | 'planned_not_implemented';               // Level 5

export type ProviderAvailabilityState =
  | 'available'
  | 'cached'
  | 'unavailable'
  | 'access_denied'
  | 'rate_limited'
  | 'timeout'
  | 'disabled_by_policy'
  | 'not_configured';

export type ProviderMatchOutcome =
  | 'positive_match'
  | 'negative_match'
  | 'no_record_found'
  | 'source_unavailable'
  | 'access_denied'
  | 'stale_data'
  | 'unsupported_query'
  | 'inconclusive_result';

export interface ProviderDescriptor {
  readonly providerId: string;
  readonly providerName: string;
  /** 1. Categories this provider is authorized to evaluate */
  readonly supportedCategories: ReadonlyArray<ProductCategory>;
  /** 2. Identifier schemes accepted by this provider */
  readonly supportedIdentifierSchemes: ReadonlyArray<IdentifierScheme>;
  /** 3. Evidence families produced ('regulatory' | 'product_identity' | 'packaging_label' | 'authentication' | 'safety_intelligence') */
  readonly evidenceFamilies: ReadonlyArray<EvidenceFamily>;
  /** 4. How data is retrieved ('local_verified_mirror' | 'authorized_partner_api' | 'deterministic_validator' | 'consumer_portal_handoff') */
  readonly retrievalMethod: EvidenceRetrievalMethod;
  /** 5. Issuing regulatory or institutional authority (e.g. 'NAFDAC', 'GS1', 'Brand Owner') + rank-ordered SourceClassification */
  readonly sourceAuthority: {
    readonly authorityCode: string;
    readonly authorityName: string;
    readonly sourceClassification: SourceClassification;
    readonly sourceCoverage: 'complete' | 'partial' | 'item_specific' | 'none';
  };
  /** 6. Honest 5-level readiness classification (Safeguard B) */
  readonly sourceReadiness: SourceReadinessLevel;
  /** 7. Freshness & cache policy (0s cache mandatory for one-time PINs/serials) */
  readonly freshnessPolicy: {
    readonly maxRecordAgeDays: number;     // e.g. 90 for registry, 14 for alert index, 0 for real-time PIN
    readonly positiveCacheTtlSeconds: number; // 0 for authentication
    readonly negativeCacheTtlSeconds: number;
  };
  /** 8. Hard per-request timeout & retry budget */
  readonly timeoutPolicy: {
    readonly timeoutMs: number;            // <= 4500ms in serverless online path
    readonly maxRetries: number;           // <= 1
  };
  /** 9. Known outbound / partner rate limit, where applicable */
  readonly rateLimitPolicy?: {
    readonly maxRequestsPerMinute: number;
    readonly scope: 'per_source_global' | 'per_client_ip';
  };
}

export interface ProviderEvaluationEnvelope {
  readonly descriptor: ProviderDescriptor;
  /** 10. Operational availability state (strictly separated from product findings) */
  readonly availabilityState: ProviderAvailabilityState;
  /** 11. Eight-state match outcome (source_unavailable / access_denied NEVER map to negative_match) */
  readonly matchOutcome: ProviderMatchOutcome;
  readonly checkedAt: string;
  readonly latencyMs: number;
  readonly cached: boolean;
  /** 12. Normalized evidence items with full field-level provenance */
  readonly items: ReadonlyArray<NormalizedEvidenceItem>;
  readonly diagnosticCode?: string; // Sanitized internal code (no stack traces, no PINs)
}

export interface IUnifiedEvidenceProvider {
  readonly descriptor: ProviderDescriptor;
  canEvaluate(input: NormalizedVerificationInput, profile: CategoryVerificationProfile): boolean;
  evaluate(
    input: NormalizedVerificationInput,
    context: { referenceNow: Date }
  ): Promise<ProviderEvaluationEnvelope>;
}
```

---

## 4. Canonical Normalized Evidence Representation (`NormalizedEvidenceItem`)

Every field in `NormalizedEvidenceItem` (`src/domain/evidence/types.ts`) directly serves an accepted Phase B.2.1 product, provenance, freshness, or audit requirement—zero speculative fields are included:

```typescript
export type MatchSpecificity =
  | 'exact_serialized_unit'      // Family D: unique PIN / AI(21) serial
  | 'exact_batch_or_lot'         // Family E: batch_number match
  | 'exact_identifier_and_pack'  // Family A/B: NRN/GTIN + productName (+ unit strength)
  | 'identifier_only_uncompared' // NRN/GTIN found, pack productName absent
  | 'product_wide_name_match'    // Family E: product-wide recall or name search
  | 'brand_only_context'         // Family E: informational brand advisory only
  | 'structural_syntax_only';    // Family C: local GTIN Modulo-10 / NRN format check

export interface NormalizedEvidenceItem {
  /** 1. Auditability: deterministic ID + matcher rule version */
  readonly evidenceId: string;
  readonly matcherRuleVersion: string;
  readonly evidenceFamily: EvidenceFamily;

  /** 2. Original source identity & classification */
  readonly source: {
    readonly providerId: string;
    readonly sourceId: string;
    readonly sourceName: string;
    readonly authorityCode: string;
    readonly sourceClassification: SourceClassification; // Rank 1..8
    readonly sourceUrl?: string;                         // Validated HTTPS URL where applicable
    readonly sourceCoverage: 'complete' | 'partial' | 'item_specific' | 'none';
  };

  /** 3. Timestamps & retrieval method */
  readonly retrievalMethod: EvidenceRetrievalMethod;
  readonly retrievedAt: string;             // When TrueLabel fetched/cached the record
  readonly sourceUpdatedAt?: string;        // Official approval/issue/lastVerifiedAt timestamp when available
  readonly checkedAt: string;               // Current verification timestamp (server UTC)

  /** 4. Product & identifier context compared (raw PINs always masked to '[PROTECTED_PIN]') */
  readonly subjectContext: {
    readonly category: ProductCategory;
    readonly identifierScheme?: IdentifierScheme;
    readonly queriedIdentifier?: string;    // Normalized NRN / GTIN / '[PROTECTED_PIN]'
    readonly matchedRecordId?: string;      // e.g. Alert number or NRN
    readonly comparedFields: ReadonlyArray<{
      readonly field:
        | 'registration_number'
        | 'product_name'
        | 'brand'
        | 'manufacturer'
        | 'applicant'
        | 'medicine_strength'
        | 'dosage_form'
        | 'active_ingredients'
        | 'gtin_check_digit'
        | 'pack_expiry'
        | 'batch_number'
        | 'security_pin';
      readonly packValue?: string;
      readonly sourceValue?: string;
      readonly comparison: 'matched' | 'mismatched' | 'not_provided' | 'inconclusive' | 'not_applicable';
    }>;
  };

  /** 5. Match specificity & 8-state evidence result */
  readonly matchSpecificity: MatchSpecificity;
  readonly matchOutcome: ProviderMatchOutcome;
  readonly regulatoryStatus?: 'active' | 'ongoing_renewal' | 'inactive' | 'unknown';

  /** 6. Freshness evaluation */
  readonly freshness: {
    readonly maxAgeDays: number;
    readonly ageDays?: number;
    readonly isStale: boolean;
  };

  /** 7. Provenance & human audit accountability */
  readonly provenance: {
    readonly evidenceClassification:
      | 'independently_verified_official'
      | 'user_entered_official'
      | 'historical_official_record'
      | 'synthetic_test_fixture'
      | 'unverified_record';
    readonly isProductionEligible: boolean;
    readonly verifiedBy?: string;
    readonly verifiedAt?: string;
    readonly userAttributionLabel?: string; // e.g. "Based on the NAFDAC result you entered on 16 Dec 2026"
  };

  /** 8. Consumer-facing plain-language finding & explicit limitations (Safeguard E) */
  readonly summaryFinding: string;
  readonly limitations: ReadonlyArray<string>;
}
```
