# Open Technical Decisions (Consolidated)

> **Purpose:** Single register of unresolved decisions that affect implementation planning or execution. This file **does not approve** decisions; it records options, impacts, owners/approvers, recommendations, and target milestones.  
> **Rule:** Do not silently convert pending decisions into approved decisions. If a decision is resolved, update this file and cross-reference the approving source (e.g. Product Owner sign-off note, updated strategy doc) in a future revision.  
> **Sources:** `docs/product-strategy/*` (especially `PHASE_B21_FINAL_REVIEW.md`, `TECHNICAL_DECISIONS.md`, `PRODUCT_DECISIONS.md`, `TERMINOLOGY_UX_STANDARDIZATION.md`, `ENGINEERING_CONSTRAINTS.md`), existing Phase C docs ([`README.md`](./README.md), [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md), [`DATA_SOURCE_IMPLEMENTATION_PLAN.md`](./DATA_SOURCE_IMPLEMENTATION_PLAN.md), [`PILOT_DATA_GOVERNANCE.md`](./PILOT_DATA_GOVERNANCE.md), [`IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md)).

---

## 1. How to Read This Register

| Field | Meaning |
|---|---|
| **ID** | Stable identifier (`PO-DEC-*`, `TD-*`, `POL-*`, `ENG-DEC-*`). |
| **Status** | `Open` (no approved resolution recorded), `Partially resolved` (some sub-items decided), or `Resolved` (documented approval exists) — use only when evidence is present in repo/docs. |
| **Owner/Approver** | Who must decide or sign off (typically Product Owner for product/UX/policy; Engineering Lead/Tech Owner for technical trade-offs within constraints). |
| **Must resolve by** | Milestone gate from [`IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md) (e.g. `Gate D1-Exit`, `Gate G1-Pilot-Launch`). |

---

## 2. Product Owner Decisions (from Phase B.2.1)

| ID | Topic (summary) | Status | Owner/Approver | Impact if unresolved | Recommendation (planning) | Must resolve by |
|---|---|---|---|---|---|---|
| PO-DEC-01 | Four primary outcome model & naming (`Verified`, `Records match — pack not authenticated`, `Discrepancy detected`, `Unable to verify`) | Open (strategy accepted in docs; implementation not shipped) | Product Owner | UI/API cannot finalize copy, tokens, or share payload semantics | Adopt names from `PHASE_B21_FINAL_REVIEW.md` §2; treat legacy `verdict` as adapter until TD-01 done | Before E.2 completion |
| PO-DEC-02 | Three-state independent safety plane & hero suppression rules | Open (strategy accepted) | Product Owner | Safety banners and decision precedence incomplete | Implement 3 states per `VERIFICATION_ENGINE_PLAN.md` §2; never show “no alert” on outage | Before D.2 exit (gating E.2) |
| PO-DEC-03 | Canonical category taxonomy, pilot scope (`medicine`, `food`, bottled/canned `beverage`), sachet water exclusion | Open (strategy accepted) | Product Owner | Classifier and seed scope ambiguous | Freeze pilot list in code config + docs; exclude sachet water and non-pilot categories from positive claims | Before E.1 seed finalization |
| PO-DEC-04 | Human/manual-portal result presentation rules (what is stored, what user entered vs system-found) | Open | Product Owner | `OfficialCheckCard` and audit payload shape uncertain | Default: store user-attributed fields only when explicitly entered; never fabricate registry rows | Before D.3 `/report`/audit finalization |
| PO-DEC-05 | 4-tier category classification precedence & ambiguity UX | Open | Product Owner | `GAP-P1-02` behavior undefined at edges | Use precedence in `VERIFICATION_ENGINE_PLAN.md` §1 context + `TARGET_ARCHITECTURE.md` domain 4 | Before E.1 classifier sign-off |
| PO-DEC-06 | Batch-specific recall when consumer omits batch number | Open | Product Owner | Alert UX can mislead or over-alarm | Recommend conservative copy: show product/brand alert context with “batch not confirmed”; do not claim batch-specific clearance | Before E.2 alert UI copy final |
| PO-DEC-07 | Pilot dataset size target (150–250) and category mix thresholds | Open (governance doc states range) | Product Owner | Seed effort and launch criteria unclear | Confirm numeric targets per category in `PILOT_DATA_GOVERNANCE.md` §9 checklist | Before G.1 |
| PO-DEC-08 | Non-pilot category unlock order and criteria (Wave 1B+ / Phase F) | Open | Product Owner | Roadmap pressure to expand scope early | Keep `GAP-P4-01` deferred; unlock only after wave gates in `IMPLEMENTATION_ROADMAP.md` §7 | Post-G.1 (as needed) |
| PO-DEC-09 | Ephemeral scan TTL (30m) and share link TTL (30d) retention policy | Partially addressed in docs | Product Owner + Legal (for audit/telemetry windows `POL-01`) | Persistence and cron scope wrong | Confirm 30m/30d; confirm audit log purge window separately (`POL-01`) | Before F.0 implementation start |

---

## 3. Technical Decisions (Engineering/Architecture)

| ID | Topic | Status | Owner/Approver | Impact if unresolved | Recommendation (planning) | Must resolve by |
|---|---|---|---|---|---|---|
| TD-01 | `ShareRecord.verdict` enum coexistence during 4-outcome migration | Open | Engineering Lead + Product Owner for copy mapping | Cannot persist new outcomes safely | Additive columns + dual-write per [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md) §3 | Gate D1-Exit |
| TD-02 | Electronics category representation before Wave 3 | Open | Engineering Lead + Product Owner | Schema churn risk if guessed | No enum change now; feature-flagged profiles only | Before any Wave 3 schema work |
| TD-03 | `RegistryStatus.ongoing_renewal` handling | Open | Engineering Lead | D1 pending state misrepresented | Add enum value additive; engine treats as `pending_or_unresolved` (no positive outcome) | Gate D1-Exit |
| TD-04 | `Alert.alertNumber` global uniqueness vs authority-scoped | Open | Engineering Lead + Data Steward | False constraint collisions across authorities | Audit collisions on Preview data; move to `@@unique([authority, alertNumber])` in Migration 2 if safe | Before Migration 2 |
| TD-05 | `ExtractionLog.rawTextExcerpt` retention/removal | Open | Engineering Lead + Privacy | Potential sensitive data retention | Stop writing new excerpts when share/scan paths hardened; drop column in Migration 2 after code audit | Before F.0 or Migration 2 |

---

## 4. Policy / Legal / Compliance Decisions

| ID | Topic | Status | Owner/Approver | Impact if unresolved | Recommendation (planning) | Must resolve by |
|---|---|---|---|---|---|---|
| POL-01 | `VerificationAudit` (and related telemetry) retention window (draft 90 days) | Open | Legal + Product Owner | Cron and Neon storage costs; compliance risk | Confirm 90 days or alternative; document in `ENVIRONMENT_AND_RELEASE_READINESS.md` and implement in F.0 | Before F.0 |
| POL-02 | SON/NCC/electronics verification pathways (Phase F research) | Open | Product Owner + Legal/Regulatory adviser as needed | Premature adapter work or unsafe claims | No adapters in pilot; research track only per `DATA_SOURCE_IMPLEMENTATION_PLAN.md` | Post-G.1 |
| POL-03 | Pilot data reviewer roster, sign-off authority, and `pcm` native-speaker sign-off process | Open | Product Owner + designated reviewers | Cannot complete `PILOT_DATA_GOVERNANCE.md` §9 or enable `pcm` safely | Name Curator/Verifier pool and two Pidgin reviewers; record approvals outside repo if required | Before E.1 dataset sign-off / before any `pcm` release |

---

## 5. Engineering Decisions (To Be Recorded as Work Proceeds)

| ID | Topic | Status | Owner/Approver | Notes |
|---|---|---|---|---|
| ENG-DEC-01 | Orphaned route strategy: redirect vs delete for `/review/confirm`, `/review/medicine`, `/result/*` subpages | Open | Engineering Lead + Product Owner (UX) | Must not break bookmarks in a harmful way; document in E.2 |
| ENG-DEC-02 | `playwright.config.ts` canonical env var: `NEXT_PUBLIC_SITE_URL` vs `NEXT_PUBLIC_APP_URL` | Open | Engineering Lead | Align with `.env.example` and `docs/ENVIRONMENT.md` |
| ENG-DEC-03 | Whether to keep `GET /api/lookup` as deprecated read-only or remove | Open | Engineering Lead | Tied to `GAP-P2-04` |
| ENG-DEC-04 | `eval/run-eval.mjs` and `eval/` dataset: implement vs formal de-scope | Open | Product Owner + Engineering Lead | Roadmap G.0 tracks this |

---

## 6. Change Log (This File)

| Date | Change |
|---|---|
| 2026-12-16 | Initial consolidation for Phase C recovery (documentation-only). |

**End of document.**