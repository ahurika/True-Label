# Workstream H — Consumer Experience Implementation Plan

> **Scope:** Implementation plan for the approved two-entry consumer verification experience (Scan or Manual Entry) in `src/app/`, aligned with Phase B.2.1 strategy and existing Phase C documents. **Documentation-only planning; no source changes in this task.**  
> **Authority:** [`docs/product-strategy/`](../../product-strategy/README.md), [`PHASE_B21_FINAL_REVIEW.md`](../../product-strategy/PHASE_B21_FINAL_REVIEW.md), [`CONSUMER_EXPERIENCE.md`](../../product-strategy/CONSUMER_EXPERIENCE.md), [`UX_FLOWS.md`](../../product-strategy/UX_FLOWS.md).  
> **Cross-References:** [`CURRENT_IMPLEMENTATION_AUDIT.md`](./CURRENT_IMPLEMENTATION_AUDIT.md) · [`GAP_ANALYSIS.md`](./GAP_ANALYSIS.md) · [`TARGET_ARCHITECTURE.md`](./TARGET_ARCHITECTURE.md) · [`VERIFICATION_ENGINE_PLAN.md`](./VERIFICATION_ENGINE_PLAN.md) · [`TESTING_AND_ACCEPTANCE_PLAN.md`](./TESTING_AND_ACCEPTANCE_PLAN.md).

---

## 1. Goals and Non-Goals

### 1.1 Goals
- Deliver the approved **two-entry** experience: **Scan a product** (`/scan/capture` → `/scan/reading`) and **Enter product details manually** (`/review/enter`), both converging on **one unified result surface** (`/result`).
- Present **exactly four primary outcomes** in user-facing copy when implemented: **Verified**, **Records match — pack not authenticated**, **Discrepancy detected**, **Unable to verify** (with legacy adapter preserved during transition per [`VERIFICATION_ENGINE_PLAN.md`](./VERIFICATION_ENGINE_PLAN.md) §10).
- Render an **independent safety plane** (`active_safety_alert`, `no_matching_alert_in_checked_index`, `safety_source_unavailable` / `safety_check_inconclusive`) as a separate banner/plane that can override hero presentation for active alerts and must always surface unavailability honestly (`GAP-P0-02`, `PO-DEC-02`).
- Make **category classification** explicit: deterministic 4-tier resolution with user confirmation when ambiguous, inline **“Checked as: … · Change”** on `/result`, pilot-scope gating for excluded categories (`GAP-P1-02`).
- Preserve all existing safety/non-authentication constraints: copied-identifier caveat on documentary matches, medicine label-only notice where applicable, no authenticity/safety claims, no prohibited terminology (`AGENTS.md` §3–§6).

### 1.2 Non-Goals (Phase C planning; not implemented here)
- No implementation of new UI components in `src/` in this document’s execution (documentation only).
- No changes to Prisma, migrations, seeds, dependencies, env files, agent rules, or deployment config.
- No introduction of new regulatory sources beyond what is planned in [`DATA_SOURCE_IMPLEMENTATION_PLAN.md`](./DATA_SOURCE_IMPLEMENTATION_PLAN.md).

---

## 2. Current State (Evidence-Based)

| Area | Current behavior (audited) | Key gaps (from [`GAP_ANALYSIS.md`](./GAP_ANALYSIS.md)) |
|---|---|---|
| Home (`/`) | Two CTAs to capture and manual entry; hero copy references documentary verification context. | Minor copy alignment for pilot framing only (`CURRENT_IMPLEMENTATION_AUDIT.md` §1). |
| Capture (`/scan/capture`) | Camera + file input, compression, passive barcode detection, `sessionStorage` handoff. | No change required to core capture mechanics beyond downstream classification/validation flows. |
| Reading (`/scan/reading`) | Posts to `/api/scans`, then auto-calls `/api/verify` with `allowAutomatedScan`, navigates to `/result`. Copies `brandName` into `productName` if missing; trusts raw AI category. | `GAP-P0-05`, `GAP-P1-02`. |
| Manual (`/review/enter`) | Form with NRN, category, identity fields, optional MAS/GSI-like inputs; calls `/api/verify`. Two submit buttons; missing `herbal`/`device` options in practice risks; uses `'other'` as auto-detect; barcode-only rejected by schema/UI in current behavior. | `GAP-P1-02`, `GAP-P1-05`, `GAP-P3-01`. |
| Result (`/result`) | Large client page rendering legacy 4-verdict headings, evidence cards, expired banner, official handoff, share/report links. | `GAP-P1-01`, `GAP-P1-02`, `GAP-P0-01`/`GAP-P0-02` presentation dependencies, missing structured “What we checked”, missing inline category switcher, missing `Safety check unavailable` banner. |
| Legacy routes | `/review/confirm`, `/review/medicine`, `/result/*` subpages, etc., remain in tree. | Orphaned confirmation walls risk inconsistent UX (`CURRENT_IMPLEMENTATION_AUDIT.md` §1). |

---

## 3. Target Information Architecture (UX)

### 3.1 Entry Points
1. **Scan a product** → `/scan/capture` → `/scan/reading` → `/result` (automatic verify when inputs sufficient).
2. **Enter product details manually** → `/review/enter` → `/result` (or inline guidance when insufficient).

### 3.2 Result Page Structure (8-block hierarchy, aligned with `CONSUMER_EXPERIENCE.md` §3)
Implement in order on `/result` (componentization planned):

1. **Safety plane banner** (top-priority when active/unavailable): `active_safety_alert` (red/alert styling per DS, never decorative), `safety_source_unavailable` / `safety_check_inconclusive` (amber), or neutral note when `no_matching_alert_in_checked_index` (copy must not claim “no recall” absolutes beyond checked index language).
2. **Primary outcome card** (one of four): distinct visual tokens/icons per outcome; mandatory copied-identifier caveat when outcome is `Records match — pack not authenticated` (and when any official handoff result is presented as documentary match context). 
3. **Category attribution bar**: `Checked as: <category label> · Change` (inline control triggering re-evaluation via `/api/verify` with updated `category`/classification state).
4. **What we checked (structured)**: five families (Regulatory/documentary, Product identity, Packaging/expiry/date, Safety alerts/index, Item authentication where applicable) with status badges/labels: **Matched**, **Conflict**, **Not applicable**, **Not checked**, **Source unavailable**. Include source name, checked date, and freshness notes where applicable.
5. **Key details**: NRN/GTIN display (normalized form shown with provenance note), brand/product/manufacturer/applicant as available, batch/expiry with explicit-date affordances (existing `DR-003` flows preserved).
6. **Actions**: primary recovery actions by outcome (e.g. retake, edit details, try manual entry, open official check handoff). Secondary: share, report (`/report` using verified `officialSources.ts` only).
7. **Official handoff / external checks**: `OfficialCheckCard` and verified links; outcome language must align to “records match” framing when applicable (no “verified by TrueLabel”).
8. **Disclaimers & help**: non-authentication statement, medicine pharmacist notice when category is `medicine`, links to `/how-it-works`, `/privacy`, `/terms`.

### 3.3 Legacy Route Handling (planning)
- **Redirect or retire** orphaned routes that reintroduce confirmation walls inconsistent with automatic scan flow: `/review/confirm`, `/review/medicine`, and per-verdict result subroutes (`/result/alert`, `/result/number-problem`, `/result/unconfirmed`, `/result/evidence`) should route users to `/result` or `/review/enter` with preserved `sessionStorage` context, or be removed in a later implementation phase. No source changes in this Phase C deliverable; the roadmap ([`IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md)) must list this as a gated cleanup task.

---

## 4. Category Classification UX

### 4.1 Deterministic 4-tier resolution (target)
1. Reliable DB/product match (when available) → suggest/confirm category from record.
2. Statutory identifier syntax & validated context (NRN patterns, GTIN context) — **`ml`/volume tokens must never imply `medicine`**.
3. User-confirmed category (manual selection or inline switch on `/result`).
4. AI suggestion (Gemini) — treated as hint only; never sole authority for regulatory branching.

### 4.2 Behaviors
- **Unclassified / ambiguous:** prompt user to choose category before proceeding to verify when safety/registry applicability cannot be determined; do not silently default to `other` as a catch-all in the same way as current `'other'` auto-detect misuse (`UM-05`).
- **Pilot-excluded categories** (`herbal`, `device`, sachet/bulk water context as defined in pilot scope): show honest message that pilot does not fully support positive regulatory verification; allow limited safety/alert checks where applicable and surface `Unable to verify` / outside-pilot outcomes with clear copy.
- **Inline switcher on `/result`:** changing category re-runs verification (`POST /api/verify`) and updates the result atomically in UI state; loading and error states must be explicit.

---

## 5. Outcome Presentation Rules

### 5.1 Four primary outcomes (copy + intent)
- **Verified**: item-level authentication valid **plus** matching identity **plus** valid applicable regulatory/documentary status **plus** unexpired/consistent label context as defined by rules; if an active safety alert exists, hero is **suppressed** in favor of safety alert hero while preserving evidence in details (`PO-DEC-02`).
- **Records match — pack not authenticated**: documentary/regulatory/identity match exists but no valid item authentication; **must** display permanent copied-identifier caveat. Visual treatment distinct from Verified (`GAP-P1-01`).
- **Discrepancy detected**: material conflict (identity, strength/ingredients where applicable, dates, invalid GTIN check digit, invalid/replayed auth, expired/inactive record where applicable) — action-oriented guidance, no authenticity claims.
- **Unable to verify**: insufficient evidence, unavailable sources, out of pilot scope, inconclusive — guidance to retake/enter details/check official sources; never imply “no problem found.”

### 5.2 Safety plane banners
- **Active safety alert**: red/alert banner with clear DO NOT USE style language consistent with product strategy; links to report/official channels via verified `officialSources.ts`.
- **Safety check unavailable / inconclusive**: amber banner stating checks could not be completed; must not claim “no alerts found.” Primary outcome remains visible with explanation.

### 5.3 Medicine-specific UI
- When `category === 'medicine'`: always show pharmacist notice (“ask a pharmacist…” / label-only). Strength confirmation flows preserved where required. No dosing/scheduling/reminder UI.

---

## 6. State Machine (Client-Oriented Planning)

```
[Home /]
  ├─→ [Scan capture] ─image→ [Reading: OCR + auto verify] ─→ [Result]
  └─→ [Manual entry] ─submit→ [Result]

[Result]
  ├─ category change → re-verify → [Result] (same route, updated state)
  ├─ share → POST /api/shares → /shares/[token] (or error UI)
  ├─ report → /report (pre-filled summary from result snapshot)
  └─ official handoff → external URLs (verified sources)
```

Error/edge states to design for explicitly:
- OCR unreadable / non-product image (when gate implemented): friendly retry + manual entry CTA.
- Verify timeout / network failure: `Unable to verify`-style messaging with retry and manual check guidance (no false negatives presented as success).
- Rate limit (429): clear wait guidance, no technical stack traces.

---

## 7. Accessibility & Localization (Requirements)

- **WCAG 2.2 AA:** touch targets ≥ 44×44px, focus-visible rings, contrast per tokens, color not sole indicator, reduced-motion respect. `VerdictSlip`/banners need accessible names and headings hierarchy.
- **Localization:** `en` default; `pcm` prepared only after native-speaker sign-off for reviewed strings (`POL-03`). No hardcoded prohibited medical claims in Pidgin until reviewed. `src/i18n/request.ts` currently hardcodes `en` (known gap) — wiring is a planned task in [`IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md), not done here.
- **Screen readers:** announce outcome and safety banner changes on route/result updates (live region or focus management plan in implementation phase).

---

## 8. Component Reuse Map (Existing → Target)

| Target UI need | Reuse / evolve existing | Notes |
|---|---|---|
| Primary outcome display | `VerdictSlip`, `VerdictIcon`, `design-system/components.css` | Add distinct `data-verdict` token for documentary match; split icons. |
| Evidence rows | `SpecRow`, `OfficialCheckCard` | Extend with “What we checked” structured table/card grid. |
| Safety banner | New `SafetyPlaneBanner` (planned) | Reuse `Surface`, alert tokens; no gradients/glassmorphism. |
| Category switcher | New control in `result/page.tsx` area + shared form primitives | Reuse `ds-input`/select patterns from `forms.css`. |
| Manual form | `review/enter/page.tsx` + `ds-*` classes | Streamline to single primary submit; collapse optional details. |
| Share/report | `/shares/[token]`, `/report` | Align copy and links to verified sources; recomputation behavior per `GAP-P2-01`. |

---

## 9. Analytics / Telemetry (Non-PII, Planning Only)

- Continue using `POST /api/events` with Zod-strict, pseudonymous hashing, and no product text (existing behavior). New events to consider in implementation: `result_viewed` (outcome category bucket only, no identifiers), `category_changed`, `official_handoff_opened`, `share_created` — **all without** NRN, names, OCR text, or raw barcodes.
- Retention alignment: follow `POL-01` and any 90-day audit/telemetry window decisions once legal-reviewed.

---

## 10. Implementation Gates (What Must Be True Before UX Is “Done”)

- All `P0`/`P1` gaps listed in §2 are addressed in code per [`GAP_ANALYSIS.md`](./GAP_ANALYSIS.md) and verified by tests in [`TESTING_AND_ACCEPTANCE_PLAN.md`](./TESTING_AND_ACCEPTANCE_PLAN.md).
- No consumer copy claims authenticity/safety beyond approved templates; prohibited terms audit passes (`copy-audit.test.ts` extended as needed).
- Playwright E2E covers: scan→result (auto), manual→result, category change on result, active alert presentation, unavailable safety presentation, share link open (when persistence implemented).

---

## 11. Traceability

| This plan section | Related Phase C docs |
|---|---|
| Two-entry + result hierarchy | `TARGET_ARCHITECTURE.md` §1–§2, `UX_FLOWS.md` (product-strategy) |
| Outcomes + safety plane | `VERIFICATION_ENGINE_PLAN.md` §§2,6,10 |
| Category | `GAP-P1-02`, `DATABASE_MIGRATION_PLAN.md` (no schema change for classifier beyond app logic), `DATA_SOURCE_IMPLEMENTATION_PLAN.md` |
| Persistence/sharing UX impacts | `GAP-P2-01`, `DATABASE_MIGRATION_PLAN.md` |

**End of document.**