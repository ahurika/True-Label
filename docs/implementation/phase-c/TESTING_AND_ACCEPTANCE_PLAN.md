# Workstream I — Testing & Acceptance Plan

> **Scope:** Define unit, integration, API, database, provider, UI/component, E2E, and security testing expectations for Phase D–G implementation. **This plan does not claim tests passed**; run results must be reported separately with commands and outcomes.  
> **Baseline tests (observed):** Vitest suite configured in `vitest.config.ts` (26 test files, 253 passing tests noted in [`CURRENT_IMPLEMENTATION_AUDIT.md`](./CURRENT_IMPLEMENTATION_AUDIT.md)). Playwright E2E in `tests/e2e/` (2 specs).  
> **Cross-References:** [`GAP_ANALYSIS.md`](./GAP_ANALYSIS.md) · [`VERIFICATION_ENGINE_PLAN.md`](./VERIFICATION_ENGINE_PLAN.md) · [`IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md).

---

## 1. Principles

1. **Deterministic domain logic first:** 100% branch coverage target for `src/domain/decision/*`, `src/domain/verdict-engine.ts` (compat layer behavior), `src/domain/classification/*`, `src/domain/identity-matching.ts`, `src/domain/strength-matching.ts`, `src/domain/date-validation.ts`.
2. **No production network calls in CI unit tests:** External providers mocked; `no-nafdac-network` guards remain mandatory.
3. **Fail-closed safety:** Tests must assert that DB/provider outages produce `safety_source_unavailable` / unavailable evidence states, never fabricated “no alert”.
4. **No image persistence assertions:** Tests assert no disk/DB writes of raw image bytes beyond ephemeral in-memory flows per design; add regression tests if upload paths change.
5. **Honest reporting:** Any “acceptance met” statement in PRs must reference actual command output (e.g. `npm run test`, `npm run test:prod`, `npm run test:e2e`) executed in the relevant environment.

---

## 2. Test Layers

### 2.1 Unit tests (Vitest, `npm run test`)
**Scope:** Pure TypeScript in `src/domain/`, `src/lib/ocr/pack-parser.ts` (unit), `src/lib/server/` pure helpers, `src/data/officialSources.ts` validation helpers.

**Required coverage areas (must exist or be added):**
- Verdict/primary-outcome mapping and precedence (per [`VERIFICATION_ENGINE_PLAN.md`](./VERIFICATION_ENGINE_PLAN.md) §6 matrix), including `GAP-P0-01` cases: active recall + authenticated PIN → safety hero + auth preserved in details; `already_verified`/`invalid_code` → `Discrepancy detected`.
- Category classifier 4-tier behavior, `\bml\b` not medicine, pilot exclusion flags (`GAP-P1-02`).
- Strength parsing edge cases (`500mg` vs `500mcg`, `20mg` vs `20mg/120mg`, unparseable → inconclusive path).
- Identity matching invariants (brand-only never satisfies product identity; `applicant` distinct from `manufacturer`).
- Alert matching: brand+product alignment, `alertStatus` filtering, `isProductWideRecall`, batch specificity rules (`GAP-P1-03`), and **no** cross-brand generic false positives.
- Date parsing/disambiguation helpers (`DR-003`) including invalid formats.
- Copy audit: `npm run test:copy` must scan new outcome/safety strings in `en.json` / `pcm.json` when localization lands.

**Existing suites to preserve:** all files under `src/domain/__tests__/`, `src/lib/db/__tests__/`, `src/lib/ocr/__tests__/`, `src/config/__tests__/`, `src/components/verdict/__tests__/`, plus `src/test/ai-extract-route.test.ts`, `src/test/api-events-route.test.ts`, `src/test/api-feedback-shares-scans-routes.test.ts`, `src/test/api-official-check-route.test.ts`, `src/test/copy-audit.test.ts`.

### 2.2 Production-mode integration tests (Vitest, `npm run test:prod`)
**Scope:** `NODE_ENV=production` guards and route-level behavior without network to NAFDAC.

**Required tests:**
- `/api/scans` rejects non-product/blank images explicitly when `isProductPackaging`/`isReadable` gates are implemented (`GAP-P2-03`); rate limit returns 429 after threshold (with mocked limiter state where appropriate).
- `/api/extract` disabled or consolidated per decision; if retained temporarily, same caps/rate limits as `/api/scans` or removed from public surface.
- `/api/shares` POST/GET behavior with persistent store once implemented; expired token → 404; no raw image/PII in stored payload.
- `/api/feedback` persistence contract once `console.info`-only behavior is fixed (`GAP-P2-04`) or explicitly documented as deprecated.
- `VerificationOrchestrator` paths: alert DB failure in production → `safety_source_unavailable` outcome flag, not `no_alert` (`GAP-P0-02`).
- Provider tests: `manufacturer-verification-provider` and `gs1-traceability-provider` SSRF/host allowlist behavior (`GAP-P2-03`), `mas-authentication-provider` production rejects `TEST-*`.

### 2.3 API route integration tests
**Scope:** HTTP handlers with mocked `VerificationOrchestrator`, `prisma`, `redis`, Gemini clients.

**Endpoints to cover:**
- `POST /api/verify`: schema validation, barcode-only allowed only when implemented, `allowAutomatedScan` semantics, error codes (`400`/`429`/`503`).
- `GET /api/lookup`: deprecation or delegation behavior per `GAP-P2-04`.
- `PATCH /api/scans/[id]/confirm`: delegated to orchestrator or removed; no direct bypass of safety/consistency rules.
- `GET /api/shares/[token]`, `POST /api/shares`: recomputation and expiry semantics after persistence migration.

### 2.4 Database tests (Prisma + Neon strategy)
**Scope:** Schema invariants and repository behavior. These may run against a local Postgres or Neon branch in CI depending on project setup; **do not run destructive migrations against Production**.

**Required tests/checks (additive):**
- `findRegistryRecordDetailed` normalized NRN queries return matches for space/hyphen variants (`GAP-P2-02`).
- `findAlertMatchDetailed` (new) returns structured outage state when DB errors in production path simulation, or via injected fault.
- Migration 1 applies cleanly on empty and backfilled Preview DBs (documented command sequence in [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md)).
- Seed validation: `isProductionEligible=true` rows pass provenance checks; synthetic fixtures excluded from production seed path.

**Manual gate (not automated in unit suite):** Neon Preview restore-point + migration dry-run before Production (`Gate D1-Exit` in roadmap).

### 2.5 Provider adapter tests
**Scope:** `src/domain/providers/__tests__/*` extended.

- `StatutoryRegistryProvider`: maps `dosageForm`, `activeIngredients`, `strength` from repository rows once `GAP-P0-03` is implemented; preserves `lastVerifiedAt`.
- `NafdacSafetyAlertProvider`: three-state availability contract; stale index behavior.
- `Gs1TraceabilityProvider`: invalid GTIN check digit → explicit `invalid_check_digit` outcome path (not silent `not_traceable` for integrity failure) once `GAP-P1-05` is implemented.
- `NafdacGreenbookProvider` / `NafdacIRIMSAdapter`: remain unavailable when `NAFDAC_LIVE_LOOKUP=false` (existing guard tests).

### 2.6 UI / component tests (Vitest + Testing Library, where applicable)
**Scope:** `src/components/*` and key page behaviors with mocked APIs.

- `VerdictSlip`: distinct `data-verdict`/tokens for `records match` vs `verified` once implemented; copied-identifier caveat rendered for documentary match.
- `OfficialCheckCard`: outcome label alignment after `PO-DEC-01` copy decisions.
- `Result` page: safety banner variants (active, unavailable, none) driven by mocked API responses; category switcher triggers re-verify call.
- `review/enter`: single primary submit, pilot-excluded category messaging, barcode-only input behavior when enabled.

### 2.7 End-to-end tests (Playwright, `npm run test:e2e`)
**Scope:** `tests/e2e/*.spec.ts` plus new specs as features land. Browsers: Mobile Chrome (Pixel 7), Mobile Safari (iPhone 13), Desktop Chrome per `playwright.config.ts` (align `NEXT_PUBLIC_SITE_URL` in config/docs as part of cleanup).

**Baseline E2E to maintain:**
- `no-nafdac-network.spec.ts`: no outbound requests to `*.nafdac.gov.ng` from client flows.
- `official-check-flow.spec.ts`: official handoff journey remains intact.

**Required new/expanded E2E scenarios (add when features exist):**
- Scan flow: image upload/camera mock path → reading → result shows expected primary outcome skeleton (mocked APIs).
- Manual entry → result for valid NRN path (mocked verify).
- Category change on result → re-verify (mocked) → UI updates.
- Active safety alert fixture → alert hero + primary outcome details preserved.
- Safety unavailable fixture → amber banner, no “no alert” claim.
- Share link opens `/shares/[token]` and renders safely (noindex respected).

**Note:** `eval/run-eval.mjs` referenced in `package.json:19` is missing (`CURRENT_IMPLEMENTATION_AUDIT.md`); do not claim evaluation harness exists until the script and dataset workflow are implemented.

### 2.8 Security & privacy tests
- Zod strictness on `POST /api/events` (existing pattern) preserved for new routes.
- No raw base64 image bodies logged; grep/assert in tests where feasible for new logging paths.
- Rate limiting enforced on OCR and share endpoints (integration tests with Redis mock or test harness).
- SSRF: `assertSafeExternalUrl`/`allowedHosts` behavior for any outbound fetch additions.

---

## 3. Acceptance Criteria (Measurable)

### 3.1 Domain & safety (blocking for pilot)
- All unit tests listed in §2.1 pass on CI (`npm run test`).
- Production-mode tests (§2.2) pass (`npm run test:prod`) including `GAP-P0-01`, `GAP-P0-02` scenarios.
- No test relies on synthetic fixtures being treated as production-eligible in production mode.
- Copy audit passes for `en.json` and any updated Pidgin copy added under review (`npm run test:copy`).

### 3.2 API & data
- All `POST` public endpoints have enforced size limits and rate limits in code and tests.
- Migration 1 applies to a clean Neon Preview branch with zero data loss on existing tables (verified by backup/restore check procedure documented in [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md)).
- Legacy share URLs render or gracefully 404 per contract after persistence changes (no silent empty success).

### 3.3 E2E & UX
- `npm run test:e2e` passes for the three Playwright projects defined in `playwright.config.ts` on CI (after config alignment if changed).
- New E2E scenarios listed in §2.7 pass when features ship.

### 3.4 Build & quality gates (from repo)
- `npm run build` succeeds with no TypeScript errors (`tsc --noEmit` in practice via Next build path as configured).
- `npm run lint` passes (or documented exceptions with justification — **not permitted** for new code).

---

## 4. What “Tests Passed” Means (Reporting Rules)

- A change is **not** accepted as tested unless the reporter states: exact command(s), working directory, environment variables relevant to the run (e.g. `NODE_ENV`), pass/fail, and date. Example format:
  - `npm run test` (Windows, Node per repo) — passed, 2026-12-16 (reporter: …).
- Phase C deliverables are planning documents; **no runtime test execution is implied or claimed here.**

---

## 5. Gaps in Current Test Infrastructure (To Track)

- Missing `eval/run-eval.mjs` and `eval/` dataset (cannot run `npm run eval` today).
- `playwright.config.ts` uses `NEXT_PUBLIC_APP_URL` while `.env.example` documents `NEXT_PUBLIC_SITE_URL` (alignment needed).
- No automated test for 30-day share TTL cron until cron route exists.

**End of document.**