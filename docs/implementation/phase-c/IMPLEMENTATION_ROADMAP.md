# Workstream J — Implementation Roadmap

> **Scope:** Dependency-aware sequencing of implementation work for Phase D–G, grounded in the existing Phase C plans. **No code changes performed in this document.**  
> **Baseline:** [`CURRENT_IMPLEMENTATION_AUDIT.md`](./CURRENT_IMPLEMENTATION_AUDIT.md), [`GAP_ANALYSIS.md`](./GAP_ANALYSIS.md), [`TARGET_ARCHITECTURE.md`](./TARGET_ARCHITECTURE.md), [`VERIFICATION_ENGINE_PLAN.md`](./VERIFICATION_ENGINE_PLAN.md), [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md), [`DATA_SOURCE_IMPLEMENTATION_PLAN.md`](./DATA_SOURCE_IMPLEMENTATION_PLAN.md), [`PILOT_DATA_GOVERNANCE.md`](./PILOT_DATA_GOVERNANCE.md), [`CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md`](./CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md), [`TESTING_AND_ACCEPTANCE_PLAN.md`](./TESTING_AND_ACCEPTANCE_PLAN.md), [`ENVIRONMENT_AND_RELEASE_READINESS.md`](./ENVIRONMENT_AND_RELEASE_READINESS.md).  
> **Strategy:** [`docs/product-strategy/`](../../product-strategy/README.md) (accepted Phase B.2.1).

---

## 1. Guiding Principles

1. **Safety before features:** Resolve `P0` correctness/safety gaps before broad UX expansion.
2. **Expand-and-contract for DB:** Additive migrations first; destructive cleanup only after code cutover and stability window.
3. **Orchestrator as single path:** All verification decisions should flow through `VerificationOrchestrator` (or its evolved engine) for user-visible checks.
4. **Pilot scope discipline:** `medicine`, `food`, bottled/canned `beverage` only until `Gate G1-Pilot-Launch` criteria in [`PILOT_DATA_GOVERNANCE.md`](./PILOT_DATA_GOVERNANCE.md) §9 are satisfied.
5. **No silent policy drift:** Any change to outcome labels, safety behavior, or category rules requires alignment with Product Owner gates listed below.

---

## 2. Milestones Overview

| Phase | Name | Focus | Primary outcomes |
|---|---|---|---|
| D.0 | Stabilization & truth-in-UI guardrails | Stop misleading public surfaces | `/reference` sanitized; copy/links audited for hardcoded false info |
| D.1 | Database & persistence foundation (additive) | Schema + Redis/Neon share+scan plans | Migration 1 applied to Preview; contracts defined |
| D.2 | Decision engine hardening | Rule order, D4 negatives, strength wiring, safety 3-state | Domain tests green; `P0` gaps closed in code paths |
| D.3 | Provider & intake hardening | OCR consolidation, rate limits, GS1 integrity, manual entry rules | `P2` intake/security gaps addressed |
| E.1 | Category classifier & pilot data pipeline | 4-tier classifier, pilot seeds, governance tooling | Classifier shipped; curated dataset ready per governance |
| E.2 | Consumer UX rollout (4 outcomes + safety plane) | Result/manual/scan UX to target model | Visual + flow parity with `CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md` |
| F.0 | Data operations & retention | Cron cleanup, share recomputation, audit retention | `PO-DEC-09` operationalized |
| G.0 | Testing & evaluation hardening | E2E expansion, eval harness decision, load sanity | Acceptance plan criteria met in CI/staging |
| G.1 | Pilot launch readiness | Ops, monitoring, runbooks, PO sign-off | Go/no-go checklist complete |

---

## 3. Dependency-Aware Sequence (Detailed)

### Phase D.0 — Stabilization & truth-in-UI guardrails (P0 quick wins)
**Prerequisites:** None (can start immediately).  
**Parallel work:** Documentation alignment in `AGENTS.md`/rules only after `Gate C-Exit` approval (not required to start code fixes).  
**Work items (planning):**
- `GAP-P0-04`: Remove synthetic/unverified fixtures from public `/reference` rendering; move fixtures to test-only modules.
- `GAP-P2-04` (partial): Replace hardcoded `/report` links with verified `officialSources.ts` entries; document verification of URLs (`Track C.1` from strategy).
- `GAP-P0-05`: Fix auto-scan `productName` fallback; remove brand-to-product fabrication in `pack-parser` fallback paths.
- Remove or gate orphaned routes that conflict with automatic flow (decision: redirect vs delete) — track as `ENG-DEC` if behavior changes.

**Deliverables:** Code changes in listed files, updated unit tests, `copy-audit`/lint/build green.  
**Exit criteria:** No synthetic NAFDAC numbers visible on production build of `/reference`; `/report` uses only verified source entries; scan reading no longer copies `brandName` into `productName`.

**Blocked by:** None.  
**Blocks:** E.2 clarity (outcome UI should not launch on top of misleading reference pages).

---

### Phase D.1 — Database & persistence foundation (additive)
**Prerequisites:** `TD-01`, `TD-03` decisions clarified or explicitly approved for additive enums; Neon Preview access; `DIRECT_URL` configured for migrations workflow.  
**Parallel work:** Redis key design review (`TD-05`) can proceed in parallel with schema review.  
**Work items:**
- Apply [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md) Migration 1 on Neon Preview: enum additions, new nullable columns, indexes, backfill scripts.
- Introduce Redis-backed `scan-store` design behind feature flag or test fallback rules (in-memory only in `NODE_ENV=test`).
- Design Neon `ShareRecord` recomputation payload shape for 4 outcomes + safety plane (no raw images).

**Deliverables:** Prisma migration files (committed in implementation phase), backfill scripts, updated `prisma/schema.prisma`, documentation of runbook.  
**Exit criteria:** Migration 1 applied on Preview with verification queries passing; rollback path tested (code rollback only).  
**Blocked by:** `TD-01`, `TD-03`, `POL-01` timing for audit retention windows (affects cron scope).  
**Blocks:** D.2 share payload alignment, F.0 cron implementation.

---

### Phase D.2 — Decision engine hardening (`P0`)
**Prerequisites:** D.0 complete for related UI copy dependencies where helpful; domain test harness stable.  
**Parallel work:** Provider adapter work can run in parallel where interfaces are agreed.  
**Work items:**
- `GAP-P0-01`: Refactor evaluation order (safety/negative auth conflicts before positive `Verified`/`Records match`); encode `already_verified`/`invalid_code` as `Discrepancy detected`.
- `GAP-P0-02`: `findAlertMatchDetailed` with fail-closed behavior; propagate `safety_source_unavailable`; update `evidence-validation.ts` alert window to 14 days; orchestrator wiring.
- `GAP-P0-03`: Map medicine fields through repository → provider → evidence; enforce strength/ingredient comparisons in primary engine path (`VERIFICATION_ENGINE_PLAN.md` §6).
- Add/extend unit tests per [`TESTING_AND_ACCEPTANCE_PLAN.md`](./TESTING_AND_ACCEPTANCE_PLAN.md) §2.1.

**Deliverables:** Changes in `verdict-engine.ts`, `repository.ts`, provider/orchestrator files, comprehensive tests.  
**Exit criteria:** All `P0` acceptance tests pass in `npm run test` and `npm run test:prod`.  
**Blocked by:** None beyond D.0 recommended.  
**Blocks:** E.2 final outcome UI behavior, G.0 E2E confidence.

---

### Phase D.3 — Provider & intake hardening (`P2`)
**Prerequisites:** D.2 decision contracts stable enough to test against.  
**Parallel work:** `GAP-P1-05` (GS1) can proceed in parallel with OCR consolidation if teams split work.  
**Work items:**
- `GAP-P2-03`: Consolidate Gemini into shared `gemini-extractor.ts`; IP rate limits, body caps, `isProductPackaging` gate, `ExtractionLog`/spend cap hooks (Redis), host allowlists on fetch adapters, remove hardcoded HMAC fallback salt in production path (`events` route) or enforce env.
- `GAP-P1-05`: GS1 invalid check digit → `Discrepancy detected`; barcode-only allowed in verify schema/manual UI where intended; remove unsafe cache behavior noted in audit.
- `GAP-P2-04`: Delegate `confirm`/`lookup` to orchestrator or deprecate; persist feedback if product wants it (or remove endpoint with approval).
- `GAP-P2-02` follow-ups: normalized NRN lookups in all relevant query paths; preserve `lastVerifiedAt` in orchestrator mapping (may overlap D.2).

**Deliverables:** API route updates, shared OCR service, updated provider tests, Playwright updates if flows change.  
**Exit criteria:** Rate-limit and size-cap tests pass; GS1 and intake edge-case tests pass.

---

### Phase E.1 — Category classifier & pilot data pipeline (`P1`)
**Prerequisites:** D.2/D.3 domain stability; `PO-DEC-05` alignment; `POL-03` reviewer roster for pilot data.  
**Parallel work:** Seed data curation can begin in parallel with classifier coding once taxonomy is frozen.  
**Work items:**
- `GAP-P1-02`: Implement deterministic 4-tier classifier, remove `ml`-as-medicine bug, pilot-scope gating, inline switcher data contract on `/result` (API/UX wiring in E.2).
- `GAP-P1-04`: Build seed validation tooling (`data/pilot-seed/*` or equivalent), curate 150–250 pilot records + active alerts per [`PILOT_DATA_GOVERNANCE.md`](./PILOT_DATA_GOVERNANCE.md).
- `GAP-P1-03`: Consolidate alert matching into `src/domain/alert-matching.ts`, add `Alert` lifecycle fields in Migration 1/2 as planned (`DATABASE_MIGRATION_PLAN.md`).

**Deliverables:** Classifier module + tests, seed validator, curated dataset artifacts (governed), migration extensions if needed.  
**Exit criteria:** Classifier unit tests green; pilot dataset passes governance checklist (manual sign-off recorded).  
**Blocked by:** `POL-03`, `PO-DEC-06` for alert batch-omission UX copy (can be TBD but must be resolved before G.1).  
**Blocks:** E.2 full category UX, G.1 launch claims.

---

### Phase E.2 — Consumer UX rollout (`P1`/`P3`)
**Prerequisites:** D.2 outcomes/safety states implemented; E.1 classifier available; `PO-DEC-01` final strings approved for `en` (and `pcm` review path defined).  
**Parallel work:** Localization file updates can proceed alongside component work.  
**Work items:**
- `GAP-P1-01`: Four outcome model in UI (`VerdictSlip`, `VerdictIcon`, CSS tokens), distinct documentary-match styling and caveat.
- Implement `SafetyPlaneBanner`, `WhatWeCheckedCard`, `CategoryAttributionBar` per [`CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md`](./CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md).
- Streamline `/review/enter` (single primary submit, collapsible optional fields), handle pilot-excluded categories messaging.
- Clean up legacy routes (redirects or removal plan executed) — requires QA review.
- `GAP-P3-02`: Wire `next-intl` locale selection only when `pcm` strings are approved; otherwise keep `en` only with extracted keys prepared.

**Deliverables:** UI components and page updates, Storybook-like manual QA notes (optional), E2E scenarios updated.  
**Exit criteria:** Manual QA checklist passed for scan/manual/result paths; accessibility smoke (keyboard, contrast spot-check) documented.

---

### Phase F.0 — Data operations & retention
**Prerequisites:** D.1 schema/persistence groundwork; `POL-01` decision on audit retention window.  
**Work items:**
- `GAP-P2-01`: Neon-backed `ShareRecord` repository, Redis-backed `scan-store` in production path, `GET /api/cron/cleanup` with `CRON_SECRET`, Vercel Cron scheduling plan documented in [`ENVIRONMENT_AND_RELEASE_READINESS.md`](./ENVIRONMENT_AND_RELEASE_READINESS.md).
- VerificationAudit/ExtractionLog/Event retention cleanup jobs aligned to `POL-01`.
- Monitoring hooks for cleanup failures (alerts/logging).

**Deliverables:** Cron route, repository changes, operational runbook notes.  
**Exit criteria:** Simulated cold start / expiry tests pass; cleanup dry-run verified on Preview data.

---

### Phase G.0 — Testing & evaluation hardening
**Prerequisites:** E.2 complete for pilot flows; F.0 complete if retention affects tests.  
**Work items:**
- Expand Playwright E2E per [`TESTING_AND_ACCEPTANCE_PLAN.md`](./TESTING_AND_ACCEPTANCE_PLAN.md) §2.7.
- Decide and implement `eval/run-eval.mjs` + dataset workflow or formally de-scope with Product Owner (document decision in [`OPEN_TECHNICAL_DECISIONS.md`](./OPEN_TECHNICAL_DECISIONS.md)).
- Load/rate-limit sanity checks for OCR endpoints (manual or scripted) in Preview.
- Fix `playwright.config.ts` to use `NEXT_PUBLIC_SITE_URL` or document canonical env name.

**Deliverables:** Test suites, CI configuration notes, evaluation harness docs (if added).  
**Exit criteria:** All automated test gates in §3 of testing plan pass in CI for the release branch.

---

### Phase G.1 — Pilot launch readiness
**Prerequisites:** G.0 green; pilot dataset signed off (`PILOT_DATA_GOVERNANCE.md` §9); all `P0`/pilot `P1` closed or explicitly waived by Product Owner with risk note.  
**Work items:**
- Final environment verification (Production variables set, `NAFDAC_LIVE_LOOKUP=false`, no debug flags).
- Rollback drill documented and optionally executed on Preview→simulate.
- Monitoring dashboards/alerts reviewed (Vercel logs, Sentry if enabled, spend cap alerts).
- Go/no-go meeting artifacts: link to this roadmap phase exit evidence.

**Deliverables:** Launch checklist signed, incident response notes, support copy for `/help`/`/report` alignment.  
**Exit criteria:** Product Owner approval recorded; no open `P0`; open `P1` items either resolved or explicitly accepted in writing (outside this doc) with mitigation.

---

## 4. Critical Path (Summary)

`D.0 → D.1 → D.2 → D.3 → E.1 → E.2 → F.0 → G.0 → G.1`

Key parallel tracks:
- Seed curation (E.1 data work) alongside classifier coding.
- `GAP-P1-05` (GS1) alongside OCR consolidation in D.3 where feasible.
- Localization string extraction alongside E.2 UI work (activation gated by `pcm` approval).

---

## 5. Effort Assumptions (Provisional — For Planning Only)

These are **not commitments**; refine during sprint planning:

| Phase | Relative effort (T-shirt, rough) |
|---|---|
| D.0 | S–M |
| D.1 | M (includes migration rehearsal) |
| D.2 | M–L (core safety logic) |
| D.3 | M |
| E.1 | M–L (data curation is human-heavy) |
| E.2 | L (UX + state + tests) |
| F.0 | M |
| G.0 | M |
| G.1 | S (coordination + checks) |

---

## 6. Product Owner Gates (Must Be Explicit)

- **Gate C-Exit (this package):** Approval to proceed from Phase C planning to Phase D implementation sequencing (this roadmap).
- **Gate D1-Exit:** Preview migration 1 applied successfully; TD-01/TD-03 confirmed.
- **Gate G1-Pilot-Launch:** Pilot dataset and all `P0`/blocking `P1` satisfied; go/no-go recorded.

---

## 7. Out of Scope for This Roadmap

- Wave 2–4 category expansions (`herbal` full, `device`, `cosmetic`/`toothpaste`, `household` split, `electronics`, `other`) beyond keeping profiles honest and gated (see `GAP-P4-01`).
- Live NAFDAC API integration (`NAFDAC_LIVE_LOOKUP`) except planning artifacts — remains `false`.
- TrueLabel Business features (`POL-02`, Phase F tracks).

**End of document.**