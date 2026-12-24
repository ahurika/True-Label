# TrueLabel Product Strategy & Architecture Specification (Phase B)

> **Working Tagline:** *Know what you're buying.*  
> **Phase:** Phase B.2.1 — Final Reconciled Product Strategy & Architecture Specification (Documentation-Only)  
> **Date:** 16 December 2026  
> **Baseline Branch:** `feat/consumer-verification-overhaul` (HEAD `b4e22e8` + accepted Phase A / A.2 integrity corrections)  
> **Status:** Reconciled through Phase B.2.1 (`PHASE_B1_CONSISTENCY_REVIEW.md`, `PHASE_B2_RECONCILIATION_REPORT.md`, and `PHASE_B21_FINAL_REVIEW.md`); awaiting final Product Owner sign-off (`Gate B-Exit`) before any Phase C/D work begins

---

## 1. Purpose of This Documentation Package

This directory (`docs/product-strategy/`) defines the target product strategy, category verification rules, multi-source evidence taxonomy, deterministic decision model, consumer and business product boundaries, data architecture, and phased engineering roadmap for **TrueLabel**.

TrueLabel is evolving from a NAFDAC-only registration lookup tool into a **category-aware product trust and authenticity platform for the Nigerian market**. Its long-term architecture accommodates all packaged consumer categories (**Food, Beverages, Packaged Water, Medicines [plus Herbals and Medical Devices], Beauty & Personal Care [Cosmetics & Toothpaste], Electronics & Electrical Products, Household Products, and Other Packaged Goods**) across five distinct evidence families (**Regulatory, Product Identity, Packaging & Label, Authentication, and Safety Intelligence**), while focusing its **initial pilot strictly on Human Pharmaceutical Medicines (`medicine`), Packaged Foods (`food`), and Bottled/Canned Beverages (`beverage`)** (`PO-DEC-03`, `PO-DEC-10`).

Crucially, this evolution:
1. **Preserves the existing technical stack** (Next.js App Router, TypeScript, Prisma, Neon Serverless PostgreSQL, Upstash Redis, Gemini Vision OCR, Vercel).
2. **Eliminates existential dependency on NAFDAC API licensing** while preserving NAFDAC as a high-priority regulatory source where applicable (including the existing browser handoff fallback).
3. **Retains all Phase A and Phase A.2 integrity safeguards** (deterministic Zero-AI verdict selection, tri-state identity matching, applicant vs. manufacturer separation, `ongoing_renewal` preservation, unit-aware medicine strength parsing, strict URL provenance validation, zero image retention, and server-side share recomputation).

---

## 2. Authoritative Status & Relationship to Legacy Repository Documents

During Phase B repository discovery, several conflicts were identified between legacy documentation and actual runtime code:

| Legacy Document | Current State in Repository | Superseded / Governed By (Upon Phase B Approval) |
|---|---|---|
| `AGENTS.md` (cites PRD v3.1) | Enforces safety boundaries, deterministic verdicts, zero image retention, and WCAG 2.2 AA, but still references mandatory pre-verdict user confirmation gates and 4 NAFDAC-only verdicts. | Retain engineering & safety invariants; update product scope and outcome references to align with `PRODUCT_REQUIREMENTS.md` and `VERIFICATION_DECISION_MODEL.md` once approved. |
| `docs/PRD.md` (Version 4.0, 20 Nov 2026) | NAFDAC-only regulatory-record comparison PRD; excludes electronics, blocks household positive checks permanently, and conflicts with automatic scan flow in `src/app/scan/reading/page.tsx`. | Superseded for Phase C–G planning by `PRODUCT_STRATEGY.md`, `PRODUCT_REQUIREMENTS.md`, and `CONSUMER_EXPERIENCE.md`. |
| `docs/architecture/application-architecture.md` | Cites PRD v3.1 and describes a `src/features/` folder tree that does not exist in `src/`. | Superseded by `SYSTEM_ARCHITECTURE.md` and `EVIDENCE_DATA_MODEL.md`. |
| `docs/product-governance/DECISION_REGISTER.md` | Records binding operational decisions `DR-001` (`NAFDAC_LIVE_LOOKUP = false`), `DR-002` (`user_entered_official` handoff), `DR-003` (explicit expiry parsing), and `DR-004` (`DM Sans` audit). | **Remains active and binding.** Extended by open governance items in `OPEN_DECISIONS_AND_RISKS.md`. |
| `docs/research/NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md` | Empirical audit of NAPAMS (`A1-7128`), Greenbook (`B4-0953`, 9,219 rows), iRIMS, and NAFDAC WordPress recall feeds (15 Dec 2026). | **Remains authoritative empirical reference** for NAFDAC source behaviour in `DATA_SOURCE_STRATEGY.md`. |

> **Important Governance Rule:** Until the Product Owner formally signs off on this Phase B package (Gate B-Exit in `ENGINEERING_ROADMAP.md`), current production safety constraints in `AGENTS.md` and `DECISION_REGISTER.md` remain strictly enforced.

---

## 3. Recommended Reading Order

Read the specification in the order below. Each document owns a distinct domain and cross-references rather than duplicates sibling documents:

| Order | Document | Primary Audience | Authoritative Scope Owned |
|---|---|---|---|
| **01** | [`PRODUCT_STRATEGY.md`](./PRODUCT_STRATEGY.md) | Product Owner, Leadership, All Engineers | Vision, Nigerian market problem, target users, product principles, 8-category scope, non-authentication truth boundaries, and success metrics. |
| **02** | [`EVIDENCE_TAXONOMY.md`](./EVIDENCE_TAXONOMY.md) | Product, Domain & Security Engineers | Definitions, truth boundaries, source classifications, freshness windows, provenance gates, and failure semantics for the **five evidence families**. |
| **03** | [`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md) | Product Managers, Regulatory & Domain Engineers | Canonical taxonomy (8 parent categories ↔ 11 granular codes ↔ 3 pilot categories + flagged unresolved mappings), authorities, readiness levels, and rollout order. |
| **04** | [`DATA_SOURCE_STRATEGY.md`](./DATA_SOURCE_STRATEGY.md) | Backend, Partnerships & Legal/Compliance | Inventory, 5-level readiness classification, and access assessment of regulatory, GS1, manufacturer/MAS, and safety sources (`NAFDAC_LIVE_LOOKUP = false` preserved). |
| **05** | [`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md) | Domain Engineers, QA | Category-aware deterministic four-outcome primary model (**`Verified`**, **`Records match — pack not authenticated`**, **`Discrepancy detected`**, **`Unable to verify`**) + independent three-state **`Safety Intelligence`** plane (`PO-DEC-01`, `PO-DEC-02`). |
| **06** | [`PRODUCT_REQUIREMENTS.md`](./PRODUCT_REQUIREMENTS.md) | Product, Frontend, Backend, QA | Functional & non-functional requirements, deterministic category precedence (`PO-DEC-05`), target vs. measured latency distinction, user stories, and error recovery. |
| **07** | [`CONSUMER_EXPERIENCE.md`](./CONSUMER_EXPERIENCE.md) | Product Designers, Frontend Engineers | End-to-end UX across the **only two primary entry paths** (Scan and Manual Entry), inline category correction, safety hero suppression & safety-unavailable states, sharing, and reporting. |
| **08** | [`EVIDENCE_DATA_MODEL.md`](./EVIDENCE_DATA_MODEL.md) | Backend & Database Engineers | Critical schema & DB enum compatibility review (`PO-DEC-04`), retention policy justification (`30m`/`30d` defaults vs `90d` pending policy), Redis/Neon persistence (`PO-DEC-09`), and seed governance (`PO-DEC-07`). |
| **09** | [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) | Full-Stack, Security & DevOps Engineers | Existing vs. evolved modular monolith architecture, 8-state provider outcome separation, category applicability matrix, and security controls. |
| **10** | [`BUSINESS_PLATFORM_STRATEGY.md`](./BUSINESS_PLATFORM_STRATEGY.md) | Product Owner, Partnerships, Platform Architects | Future **TrueLabel Business** surface (manufacturer & authorised distributor onboarding, product enrolment, serialized codes) and strict trust-isolation walls. |
| **11** | [`ENGINEERING_ROADMAP.md`](./ENGINEERING_ROADMAP.md) | Engineering Lead, Product Owner, QA | Reconciled delivery roadmap separating decisions, permissions, two-person seed curation, schema evolution, backend/UX build, narrowed pilot validation, and category expansion. |
| **12** | [`OPEN_DECISIONS_AND_RISKS.md`](./OPEN_DECISIONS_AND_RISKS.md) | Product Owner, Legal, Engineering Lead | Authoritative Decision Register categorized across approved-in-principle, pending, technical-validation, and policy-approval gates (`PO-DEC-01`..`10`), external permissions, and risks. |
| **13** | [`PHASE_B1_CONSISTENCY_REVIEW.md`](./PHASE_B1_CONSISTENCY_REVIEW.md) | Product Owner, Auditors | Preserved historical read-only consistency audit that identified the Phase B.1 findings resolved in Phase B.2. |
| **14** | [`PHASE_B2_RECONCILIATION_REPORT.md`](./PHASE_B2_RECONCILIATION_REPORT.md) | Product Owner, Engineering Lead | Audit trail of Phase B.2 reconciliations and decision mapping. |
| **15** | [`PHASE_B21_FINAL_REVIEW.md`](./PHASE_B21_FINAL_REVIEW.md) | Product Owner, Auditors, Engineering Lead | Final Phase B.2.1 consistency & safety review covering safety source availability, retention justification, canonical category taxonomy, DB enum review, and final `Gate B-Exit` sign-off status. |

---

## 4. Epistemic Labelling Convention

Every document in this package uses four explicit epistemic tags so engineers never confuse verified capabilities with proposals or unconfirmed external assumptions:

- **[Verified Fact]** — Directly confirmed in the TrueLabel codebase (`feat/consumer-verification-overhaul`), empirical audit (`docs/research/NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md`), or published statutory documentation.
- **[Approved Direction]** — Product direction explicitly mandated for Phase B (e.g., two entry paths, 8-category long-term scope, NAFDAC independence, stack preservation).
- **[Architectural Proposal]** — Concrete engineering or UX design proposed in Phase B to satisfy the approved product direction; subject to Phase B review before code changes begin.
- **[Unresolved / Requires Confirmation]** — External legal permission, third-party technical capability, or product-owner policy choice that cannot be assumed without formal verification.

---

## 5. Change Maintenance Protocol

1. **Single Source of Truth per Topic:** Do not copy decision tables from `VERIFICATION_DECISION_MODEL.md` or source access tables from `DATA_SOURCE_STRATEGY.md` into other files; link to the owning section instead.
2. **Decision Register Linkage:** Whenever an item in `OPEN_DECISIONS_AND_RISKS.md` is resolved by the Product Owner or written regulatory correspondence, record a numbered `DR-00X` entry in `docs/product-governance/DECISION_REGISTER.md` and update the affected specification file in the same commit.
3. **Code Traceability:** Phase D–G pull requests must cite the specific requirement ID (`FR-XX`, `NFR-XX`) from `PRODUCT_REQUIREMENTS.md` and the phase gate from `ENGINEERING_ROADMAP.md`.
