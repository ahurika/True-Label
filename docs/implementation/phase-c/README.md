# TrueLabel Phase C — Implementation Readiness & Technical Planning

> **Phase:** Phase C — Repository Audit, Gap Analysis & Implementation Architecture Plan (Read-Only Planning Phase)  
> **Date:** 16 December 2026  
> **Baseline Branch:** `feat/consumer-verification-overhaul` (HEAD `b4e22e8` + preserved Phase A / A.2 working-tree changes)  
> **Authoritative Strategy Baseline:** [`docs/product-strategy/`](../../product-strategy/README.md) (reconciled through [`PHASE_B21_FINAL_REVIEW.md`](../../product-strategy/PHASE_B21_FINAL_REVIEW.md))  
> **Execution Boundary:** **Strictly read-only engineering planning.** Zero source code, Prisma schema, migration, seed, dependency, environment, or deployment modifications were made during Phase C.

---

## 1. Purpose of This Package

This directory (`docs/implementation/phase-c/`) translates the accepted **Phase B / B.2 / B.2.1 product strategy** into a concrete, file-and-function-level engineering plan tailored to the existing TrueLabel Next.js 15 / TypeScript / Prisma 6 / Neon PostgreSQL / Upstash Redis / Gemini Vision repository.

Every specification in this folder is anchored to empirical inspection of the actual codebase—preferring **incremental evolution of working modules** over unnecessary rewrites—so subsequent implementation phases (`Phase D.0` through `Phase G.1`) can execute deterministically without inventing requirements or regressing existing Phase A / A.2 integrity safeguards.

---

## 2. Authority Hierarchy & Legacy Documentation Conflicts

During Phase C repository inspection, five legacy documents outside `docs/product-strategy/` were found to conflict with either the accepted Phase B.2.1 strategy or current runtime code. Engineers implementing Phase D–G MUST follow the resolution rules below:

| Document | Factual Conflict Identified in Repository | Authoritative Resolution for Implementation |
|---|---|---|
| [`docs/product-strategy/*`](../../product-strategy/README.md) + [`PHASE_B21_FINAL_REVIEW.md`](../../product-strategy/PHASE_B21_FINAL_REVIEW.md) | None (reconciled in Phase B.2.1). | **Primary Product & Architecture Baseline** for all Phase D–G work, subject to explicit resolution of pending decisions in [`OPEN_TECHNICAL_DECISIONS.md`](./OPEN_TECHNICAL_DECISIONS.md). |
| [`docs/product-governance/DECISION_REGISTER.md`](../../product-governance/DECISION_REGISTER.md) | `DR-002` names outcomes using legacy 4-verdict labels (`Registered and matches`, `Number problem`, `Could not confirm`). | **`DR-001` (`NAFDAC_LIVE_LOOKUP = false`), `DR-002` (handoff guardrails & user-entry attribution), `DR-003` (explicit expiry parsing), and `DR-004` (`DM Sans`) remain binding**; outcome labels evolve to the 4-outcome model (`Records match — pack not authenticated`, `Discrepancy detected`, `Unable to verify`). |
| [`AGENTS.md`](../../../AGENTS.md) & `.agents/rules/*` | Cites `PRD v3.1`, mandates pre-verdict user confirmation walls on every scan (§7), permanently blocks `household` positive checks (§6.2), and defines 4 NAFDAC-only verdicts (§5). | **Preserve all safety, non-authentication, medicine label-only, zero-image-persistence, accessibility, and testing invariants.** Update verdict names, automatic scan intake, and category applicability in `AGENTS.md` only after Product Owner approves `Gate C-Exit`. |
| [`docs/PRD.md`](../../PRD.md) (v4.0, 20 Nov 2026) | NAFDAC-only scope; overloads `other` for `"Unknown categories"` (§3.2, line 1205); assumes mandatory pre-verdict confirmation screens (`/review/confirm`). | Superseded on outcome semantics, category taxonomy, and intake flow by `docs/product-strategy/PRODUCT_REQUIREMENTS.md` and [`CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md`](./CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md). Retention notice in §15.4 (`90-day` analytics/audit window pending legal review) **remains active** (`POL-01`). |
| [`docs/architecture/application-architecture.md`](../../architecture/application-architecture.md) & [`docs/website-verification-investigation.md`](../../website-verification-investigation.md) | `application-architecture.md` describes a non-existent `src/features/*` tree; `website-verification-investigation.md` predates `DR-001` (`NAFDAC_LIVE_LOOKUP = false`). | **Outdated — do not follow.** Superseded by [`TARGET_ARCHITECTURE.md`](./TARGET_ARCHITECTURE.md) and [`DATA_SOURCE_IMPLEMENTATION_PLAN.md`](./DATA_SOURCE_IMPLEMENTATION_PLAN.md). |

---

## 3. Recommended Reading Order (All 14 Phase C Deliverables)

| Order | Deliverable | Workstream Covered | Primary Audience & Purpose |
|---|---|---|---|
| **01** | [`README.md`](./README.md) | Overview | Scope, authority rules, legacy conflict map, and reading order. |
| **02** | [`CURRENT_IMPLEMENTATION_AUDIT.md`](./CURRENT_IMPLEMENTATION_AUDIT.md) | **Workstream A** | Code-verified audit of all routes, providers, domain logic, DB/cache stores, tests, and the 8-level feature-status matrix. |
| **03** | [`GAP_ANALYSIS.md`](./GAP_ANALYSIS.md) | **Workstream B** | De-duplicated `P0`–`P4` gap registry with `file:line` evidence, remediation plans, and testable acceptance criteria. |
| **04** | [`TARGET_ARCHITECTURE.md`](./TARGET_ARCHITECTURE.md) | **Workstream C** | Modular monolith evolution across 12 domains, unified `IUnifiedEvidenceProvider` contract, and `NormalizedEvidenceItem` schema. |
| **05** | [`VERIFICATION_ENGINE_PLAN.md`](./VERIFICATION_ENGINE_PLAN.md) | **Workstream D** | 14-step deterministic evaluation pipeline, 4 primary outcomes, 3-state independent safety plane, conflict/outage rules, and legacy coexistence. |
| **06** | [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md) | **Workstream E** | Prisma schema review, `TD-01`..`TD-05` resolution, expand-and-contract `DIRECT_URL` migration plan, and Upstash Redis vs. Neon persistence/retention. |
| **07** | [`DATA_SOURCE_IMPLEMENTATION_PLAN.md`](./DATA_SOURCE_IMPLEMENTATION_PLAN.md) | **Workstream F** | 5-level readiness plan across Greenbook, NAPAMS, iRIMS, Alerts, MAS, GS1, SON, NCC, and Manufacturer APIs (`NAFDAC_LIVE_LOOKUP = false`). |
| **08** | [`PILOT_DATA_GOVERNANCE.md`](./PILOT_DATA_GOVERNANCE.md) | **Workstream G** | Two-person curation SOP (`Curator != Verifier`) for 150–250 pilot records (`medicine`, `food`, bottled/canned `beverage`) and recall alerts. |
| **09** | [`CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md`](./CONSUMER_EXPERIENCE_IMPLEMENTATION_PLAN.md) | **Workstream H** | Two-entry UX plan (Scan & Manual Entry), visual separation of `Verified` vs. `Records match`, safety override & unavailable banners, and component reuse map. |
| **10** | [`TESTING_AND_ACCEPTANCE_PLAN.md`](./TESTING_AND_ACCEPTANCE_PLAN.md) | **Workstream I** | Unit, production-mode integration, component, Playwright E2E, and security test suites with explicit acceptance criteria. |
| **11** | [`IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md) | **Workstream J** | Dependency-aware 9-phase execution roadmap, critical path, provisional effort assumptions, and Product Owner gates. |
| **12** | [`ENVIRONMENT_AND_RELEASE_READINESS.md`](./ENVIRONMENT_AND_RELEASE_READINESS.md) | **Workstream K** | Local, Preview, and Production environment variable matrix, startup validation, Preview preflight gate, and Neon DB isolation safeguards. |
| **13** | [`OPEN_TECHNICAL_DECISIONS.md`](./OPEN_TECHNICAL_DECISIONS.md) | Governance | Consolidated register of pending Product Owner (`PO-DEC`), technical (`TD`), policy (`POL`), and engineering (`ENG-DEC`) decisions. |
| **14** | [`PHASE_C_READINESS_REPORT.md`](./PHASE_C_READINESS_REPORT.md) | Synthesis | Consolidated executive summary, pilot readiness checklist, and final Phase C recommendation. |
