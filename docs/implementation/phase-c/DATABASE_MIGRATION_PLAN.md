# Workstream E — Database & Migration Plan

> **Scope:** Prisma/Neon schema evolution, Upstash Redis state, retention, and migration safety for Phase D. No migration executed in Phase C.

## 1. Schema Review (Current)

Relevant models (`prisma/schema.prisma`):
- `RegistrySource` / `RegistryRecord`: good provenance base (`sourceUrl`, `retrievedAt`, `lastVerifiedAt`, `evidenceClass`, `isProductionEligible`, `fieldProvenance` JSON). Gaps: no `normalizedRegistrationNumber`, no `changeHistory`/status-history, `RegistryStatus` missing `ongoing_renewal` (`TD-03`), raw `equals` lookup misses normalized variants.
- `Alert`: has provenance/freshness fields but lacks lifecycle/specificity fields needed by decision model (`alertStatus` active/withdrawn/resolved/superseded, `isProductWideRecall`, `affectedBatches[]`/structured batch scope, optional authority scope key). `alertNumber` is globally unique (`TD-04`).
- `ShareRecord`: stores legacy `Verdict` enum only (`TD-01`), has TTL but no durable recomputation payload for 4-outcome+safety-plane; no `safetyAlertState`.
- `ExtractionLog`: stores `rawTextExcerpt` (TD-05 sensitive), no spend/cost counters.
- `VerificationAudit`: useful append-only audit table but can hold sensitive detail JSON; no explicit retention cleanup job.

Migrations present: `0_init`, `20261123200000_add_evidence_classification`, `20261214124500_add_verification_audit`, `20261215181500_add_official_check_events`. `migration_lock.toml` is absent in worktree (verify before D.1).

## 2. Required Additive Changes

### Migration 1 (additive, backward compatible)
- `RegistryStatus` enum: add `ongoing_renewal` (keep existing values; do not remove/rename).
- `Verdict` enum: add `item_verified`, `documentary_match`, `discrepancy_detected`, `unable_to_verify` (keep legacy values until cutover; TD-01).
- `RegistryRecord`: add `normalizedRegistrationNumber String?`, `changeHistory Json?` (or `RegistryRecordStatusHistory` table), optional `strengthText String?`, optional `barcodeGtin String?`; backfill normalized NRN.
- `Alert`: add `alertStatus String?` (`active|withdrawn|resolved|superseded` default `active` for existing rows after review), `isProductWideRecall Boolean @default(false)`, `affectedBatches String[] @default([])`, `affectedSerials String[] @default([])`, `authority String?` (default NAFDAC).
- `ShareRecord`: add `primaryOutcome String?`, `safetyState String?`, `verdictPayload Json?`, `engineVersion String?`, `policyVersion String?`; keep existing `verdict` for legacy render.
- `ExtractionLog`: add `costUsdMicros Int?`/`estimatedCostUsd Decimal?`, `promptTokens Int?`, `completionTokens Int?`, `model String?`; mark `rawTextExcerpt` deprecated.
- Indexes: `RegistryRecord(normalizedRegistrationNumber, category)`, `RegistryRecord(sourceId, normalizedRegistrationNumber)`, `Alert(alertStatus, checkedAt)`, `Alert(brandName)`, `ShareRecord(expiresAt)`, `VerificationAudit(createdAt)`.

### Migration 2 (post-cutover, only after code no longer reads/writes removed fields)
- Make `normalizedRegistrationNumber` required after backfill verification.
- Drop `ExtractionLog.rawTextExcerpt` (TD-05) after code stops writing it.
- Resolve TD-04 unique scope: move from global `alertNumber @unique` to `@@unique([authority, alertNumber])` or `@@unique([sourceId, alertNumber])` with data audit.
- Optionally collapse legacy `Verdict` values only after ShareRecord/history rows migrated and no reader depends on them.

## 3. Enum / Status Strategy

| Decision | Plan |
|---|---|
| TD-01 ShareRecord legacy verdict | **Additive dual-write.** Add new outcome fields; keep `verdict` legacy enum column nullable-to-legacy-compatible during transition. New writes set both (`primaryOutcome/safetyState` + mapped legacy `verdict`). Readers prefer new fields, fallback to legacy. Migrate old rows with backfill script. Do not break old share links. |
| TD-03 `ongoing_renewal` | Add `ongoing_renewal` to `RegistryStatus` now (additive). Decision engine treats as D1 `pending_or_unresolved` => no positive outcome; display "Registration renewal in progress / status unresolved" detail. Do not map to `active`. |
| TD-02 electronics | No enum change now. Reserve by keeping category profile system extensible; add enum value only in Wave 3 migration after pilot. |
| TD-04 alertNumber uniqueness | Keep current unique constraint in Migration 1 to avoid destructive change; add authority/source columns. Before Migration 2, run collision audit across authorities. Only then replace unique index. |

## 4. Index / Query Support

- NRN lookup: index `normalizedRegistrationNumber` and query by normalized value (`GAP-P2-02`). Keep existing unique `[sourceId, category, registrationNumber]` for provenance identity; add unique/guard for normalized form only after collision audit.
- Alert lookup: index `alertStatus, checkedAt` and `brandName`; consider trigram/GIN only if product-name scans require it later (not pilot-critical).
- Share cleanup/read: index `expiresAt`, keep `tokenHash` unique.
- Audit cleanup: index `createdAt`.
- Do not add indexes speculatively for JSON payload paths until query patterns exist.

## 5. Redis vs Postgres Responsibilities

| Data | Store | TTL / retention | Notes |
|---|---|---|---|
| Ephemeral scan session (`scanId`, extracted fields, confirmations) | Upstash Redis | 30 min (`EX 1800`) | No raw image, no `rawTextExcerpt` (TD-05). In-memory Map only in tests. |
| OCR/verification rate limits | Upstash Redis | windowed counters | Fail closed for expensive OCR; fail open only for low-risk endpoints if explicitly decided. |
| Daily AI spend counter | Upstash Redis | UTC day key TTL 48h | Blocks new OCR when cap reached; logs metric. |
| Verification result cache (if kept) | Upstash Redis | short TTL (e.g. 5-15 min) | Key must include normalized input + policy version. |
| Share records | Neon Postgres (`ShareRecord`) | 30 days (`expiresAt`) | Durable, token hash only; recompute/redact on read. |
| Registry/alerts/audits/events | Neon Postgres | see retention table | system of record. |

## 6. Data Retention

| Record | Retention | Enforcement |
|---|---|---|
| Scan session (Redis) | 30 minutes | Redis TTL |
| Share record (Postgres) | 30 days | `expiresAt` + daily cleanup cron hard-delete |
| VerificationAudit | 90 days pending `POL-01` legal sign-off | cleanup cron deletes rows older than configured window; keep aggregate metrics only if needed |
| ExtractionLog | 30-90 days operational (recommend 30) | cleanup cron; no raw OCR text after TD-05 |
| OfficialCheckEvent/Feedback (future durable) | 90 days pending `POL-01` | cleanup cron |
| RegistryRecord/Alert/RegistrySource | indefinite, versioned | no TTL deletion; use status/history/supersession |

## 7. Migration & Rollback Safety

Pre-migration:
- Run on Neon branch/Preview first; use `DIRECT_URL` for migrations, pooled URL for app runtime.
- Take Neon restore point / backup snapshot before Production migration.
- Verify `migration_lock.toml` and migration history are clean.

Execution (expand-and-contract):
1. Additive Migration 1 (new nullable columns/enums/indexes only).
2. Deploy code that writes both old+new shapes and reads new-with-fallback.
3. Backfill `normalizedRegistrationNumber`, `alertStatus`, share outcome payloads, legacy verdict mappings.
4. Verify row counts, null checks, and query plans.
5. Flip readers to new fields.
6. After stability window, run Migration 2 cleanup.

Rollback:
- Migration 1 rollback is code rollback only (schema remains additive).
- Do not run destructive down-migrations in Production.
- If bad deploy after Migration 1: roll back app to previous Vercel deployment; data remains readable by fallback code.
- If Migration 2 needed rollback: restore from Neon backup/point-in-time; this is why Migration 2 is post-cutover only.

## 8. Seed Strategy

- Keep `prisma db seed` idempotent and provenance-validated.
- Separate datasets: `test-fixtures` (non-production only), `pilot-curated` (production-eligible), `pilot-alerts` (production-eligible active recalls/alerts).
- `NODE_ENV=production` seed path must refuse rows missing provenance or marked synthetic when `isProductionEligible=true`.
- Seed order: RegistrySource -> RegistryRecord -> Alert -> optional audit/event fixtures (non-prod).
- Use stable natural keys/upserts (`sourceId+category+registrationNumber`; authority+alertNumber after TD-04 decision).

## 9. Local / Preview / Prod DB Workflow

| Environment | DB | Workflow |
|---|---|---|
| Local | local Postgres or Neon dev branch | `prisma migrate dev` only for new migrations; `prisma db seed` with test fixtures; never point to Production. |
| Preview (Vercel) | Neon branch per environment | run `prisma migrate deploy` with `DIRECT_URL`; seed curated pilot subset only when approved; run smoke tests. |
| Production | Neon primary | preflight backup/restore point; `prisma migrate deploy`; no `migrate dev`; deploy app; run post-migration checks; enable cron cleanup. |

Post-migration checks: enum values present; backfill counts match; share reads for legacy tokens succeed; NRN normalized lookup hit rate smoke test; no `rawTextExcerpt` writes after TD-05 cutover.
