# Workstream D — Verification Engine Plan

> **Purpose:** Define the deterministic verification decision engine for Phase D implementation, evolving current runtime logic into the Phase B.2.1 four-outcome, two-plane model without breaking working Phase A / A.2 safeguards.

## 1. Inputs

`POST /api/verify` / orchestrator input (`OfficialCheckInput` today, normalized into a future `VerificationRequest`):

| Field | Type / source | Role |
|---|---|---|
| `registrationNumber` | user/scan/manual | D1 candidate key (normalized before comparison) |
| `isNumberConfirmedByUser` | boolean | required for any positive D1 NRN match; default `false` for OCR |
| `brand`, `productName`, `manufacturer`, `applicant`, `countryOfManufacture` | user/scan | D2 identity comparison |
| `category` / resolved category | user/scan/classifier | selects category profile and source applicability |
| `medicineStrength`, `dosageForm`, `activeIngredients`, `isStrengthConfirmedByUser` | user/scan | D3 label-content/strength gate (medicine) |
| `batchNumber`, `manufactureDate`, `expiryDate` | user/scan | D3 + D5 batch-specific safety matching |
| `barcodeData`, `serialNumber` | user/scan/manual | Family C/D identifiers; barcode-only requests allowed in target state |
| `packText` | OCR/manual text | D5 affected-pack evidence (explicit mentions only) |
| `isNameSearch`, `allowAutomatedScan` | booleans | route behavior / source gating; never creates a positive verdict |

Pre-normalization (deterministic, before evaluation): trim/collapse whitespace; normalize NRN (`normalizeRegistrationNumber`); normalize text for compare (`normalizeText`); parse/validate dates (`parseExplicitExpiryDate`, ISO batch/expiry where present); preserve raw submitted values in audit payload for explainability.

## 2. Outputs

Primary outcome (mutually exclusive, `PO-DEC-01`):
- `Verified` (`item_verified`) — only when `D4 valid_item_authentication` AND matching `D2` AND valid applicable `D1` AND unexpired `D3`.
- `Records match — pack not authenticated` (`documentary_match`) — documentary/regulatory/identity match, but no valid item-level authentication.
- `Discrepancy detected` (`discrepancy_detected`) — conflict/negative evidence.
- `Unable to verify` (`unable_to_verify`) — insufficient/inconclusive/unavailable/out-of-scope evidence.

Independent safety plane (`PO-DEC-02`, never merged into primary outcome):
- `active_safety_alert` (red)
- `no_matching_alert_in_checked_index` (neutral)
- `safety_source_unavailable` / `safety_check_inconclusive` (amber, explicit unavailable state)

Legacy compatibility outputs (Phase D transition): `verdict` (legacy v4) + `consumerVerdict` may be emitted by adapter until `TD-01` migration completes; new UI/API contracts prefer `primaryOutcome` + `safetyState`.

## 3. Source Adapters

All adapters implement the unified contract (`TARGET_ARCHITECTURE.md` §4):

```ts
interface IUnifiedEvidenceProvider {
  readonly name: string;
  readonly family: 'A' | 'B' | 'C' | 'D';
  readonly supportedCategories: ProductCategory[];
  isAvailable(): boolean;
  verify(input: VerificationRequest): Promise<NormalizedEvidenceItem[]>;
}
```

Initial adapters:
- `StatutoryRegistryProvider` (Family A, DB curated records) — production eligible now.
- `NafdacGreenbookProvider` (Family A, live) — **disabled by default** (`NAFDAC_LIVE_LOOKUP=false`, `DR-001`).
- `NafdacIrimsProvider` (Family A, live) — disabled by default.
- `NafdacSafetyAlertProvider` / alert evidence adapter (Family B).
- `Gs1TraceabilityProvider` (Family C) — syntax/parse + optional resolver; no live resolver in pilot unless configured.
- `ManufacturerVerificationAdapter` (Family D) — negative-only unless authorized/configured.

## 4. Normalized Evidence Object

Every provider returns `NormalizedEvidenceItem[]` (no raw HTML/PII):

| Field | Purpose |
|---|---|
| `provider` | stable provider id |
| `family` (`A`-`D`) | evidence family |
| `status` | `positive_match | negative_match | inconclusive | unavailable | not_applicable` |
| `matchedFields[]` | fields that matched/conflicted |
| `confidence` | `high | medium | low` (deterministic source-based) |
| `sourceName`, `sourceType`, `sourceUrl` | provenance |
| `checkedAt` | ISO timestamp |
| `freshnessState` | `fresh | stale | unknown` |
| `authority` | `NAFDAC`, `GS1`, `Manufacturer`, etc. |
| `applicability` | reason when `not_applicable` / excluded |
| `explanation` | bounded human-safe summary |
| `rawRef` | internal IDs/hashes only (no raw OCR text, no raw phone) |

## 5. Evidence Ranking & Conflict Rules

Rank evidence by (deterministic): applicability to resolved category -> authority class (`D` for item auth, `A` statutory, `B` safety, `C` structural) -> confidence -> freshness -> identity specificity (NRN+brand+product+manufacturer > NRN only > name only).

Conflict rules:
- `negative_match` on the same checked dimension beats `positive_match` for that dimension (e.g., invalid GS1 check digit, invalid/replayed PIN, explicit NRN/product mismatch, active recall on matched batch).
- Cross-source identity conflict (`consistency.ts` critical: NRN/product/manufacturer/country/active_ingredients/strength/dosage_form) => `Discrepancy detected` or `Unable to verify` per rule below; never `Verified`/`Records match`.
- A source `unavailable`/timeout is recorded as unavailable evidence; it never becomes positive evidence and never becomes "no alert"/"not found".
- Name-search results are candidate leads only; they cannot produce `Verified` or `Records match` without NRN-confirmed comparison path.

## 6. Final Verdict Rules (Deterministic Evaluation Order)

The evaluator computes D1-D5 states, then selects outcome. No AI verdict selection.

### Step-by-step pipeline
1. **Normalize & validate input**: trim, normalize NRN/text/dates, compute resolved category (`GAP-P1-02` classifier). Reject malformed request with `400`.
2. **Determine applicability**: category profile selects required/optional families and pilot scope. Pilot-excluded category => primary cannot be positive; continue to safety check if identifiers exist.
3. **Collect evidence** (parallel, timeout-bounded): adapters emit `NormalizedEvidenceItem[]`; capture unavailable/timeout as evidence.
4. **Evaluate D5 safety (independent)**: `active_safety_alert` | `no_matching_alert_in_checked_index` | `safety_source_unavailable` | `safety_check_inconclusive`.
5. **Evaluate D4 item authentication**: `valid_item_authentication` | `invalid_or_replayed` | `not_supported` | `not_checked`.
6. **Evaluate D1 regulatory/documentary**: `valid_registration_or_license` | `invalid_or_not_found` | `expired_or_inactive` | `pending_or_unresolved` | `not_applicable` | `source_unavailable`.
7. **Evaluate D2 identity consistency**: `consistent` | `material_mismatch` | `insufficient_identity_evidence`.
8. **Evaluate D3 label/freshness**: `consistent` | `date_or_content_conflict` | `insufficient_label_evidence`.
9. **Apply negative/conflict short-circuits** (before positives):
   - D4 `invalid_or_replayed` => `Discrepancy detected`.
   - D1 `expired_or_inactive` OR explicit NRN belongs to different product/brand/manufacturer (complete source) => `Discrepancy detected` (`Number problem` detail).
   - D2 `material_mismatch` (brand/product/manufacturer/strength/ingredients/dosage form/country where required) => `Discrepancy detected`.
   - D3 `date_or_content_conflict` (expired product date, GTIN/expiry/batch mismatch where authoritative) => `Discrepancy detected`.
   - Invalid GTIN check digit => `Discrepancy detected` (identifier integrity conflict).
10. **Apply positive eligibility gates**:
    - `Verified`: D4 valid + D2 consistent + D1 valid/applicable + D3 not conflicting + required confirmations present.
    - `Records match — pack not authenticated`: D4 not valid, but D1 valid/applicable + D2 consistent + D3 not conflicting + required confirmations/complete-enough identity present; no unresolved blocking conflict.
11. **Otherwise `Unable to verify`** with reason: `source_unavailable`, `incomplete_identity_match`, `inconclusive_result`, `unsupported_category`, `outside_pilot_scope`, `safety_check_inconclusive` does *not* force Unable-to-verify by itself but must be displayed.
12. **Apply D5 presentation override (PO-DEC-02)**: if D5=`active_safety_alert`, suppress Verified/Records-match hero and render Safety-alert hero; keep primary outcome/evidence in details. If D5 unavailable, render amber "Safety check unavailable" regardless of primary outcome.
13. **Assemble response**: primary outcome, safety state, evidence summary (5 families), checked/not-checked/unavailable statuses, freshness dates, copied-identifier caveat when documentary match appears, and internal reason codes.
14. **Persist audit/share-safe snapshot** (Phase D.2+): store normalized evidence refs, outcome, safety state, timestamps, hash/IDs; no raw OCR/image/phone.

### Outcome matrix (condensed)

| D4 | D1 | D2 | D3 | D5 | Primary outcome | Notes |
|---|---|---|---|---|---|---|
| valid | valid/applicable | consistent | consistent/not conflicting | any | `Verified` (hero suppressed if D5 active) | D5 active => safety hero + auth preserved in details |
| invalid/replayed | any | any | any | any | `Discrepancy detected` | cloned/replayed/invalid PIN |
| not valid/checked | valid/applicable | consistent | consistent/not conflicting | any | `Records match — pack not authenticated` | requires confirmed NRN + identity completeness |
| any | expired/inactive/explicit mismatch | any | any | any | `Discrepancy detected` | number/record problem |
| any | any | material mismatch | any | any | `Discrepancy detected` | identity/strength/ingredient conflict |
| any | any | any | date/content conflict | any | `Discrepancy detected` | expired/GTIN-batch-expiry conflict |
| not valid/checked | unavailable/not found in partial source | insufficient | insufficient | no match/unavailable | `Unable to verify` | never infer absence from partial source |
| not valid/checked | not applicable | insufficient | insufficient | no match/unavailable | `Unable to verify` | unsupported/out-of-pilot |

## 7. Reason Codes

Primary outcome reasons (stable, machine-readable):
- `VERIFIED_ITEM_AUTHENTICATED`
- `VERIFIED_WITH_REGULATORY_AND_IDENTITY_MATCH`
- `RECORDS_MATCH_PACK_NOT_AUTHENTICATED`
- `DISCREPANCY_INVALID_OR_REPLAYED_AUTHENTICATION`
- `DISCREPANCY_EXPIRED_OR_INACTIVE_REGISTRATION`
- `DISCREPANCY_REGISTRATION_IDENTITY_MISMATCH`
- `DISCREPANCY_STRENGTH_OR_INGREDIENT_MISMATCH`
- `DISCREPANCY_DATE_OR_CONTENT_CONFLICT`
- `DISCREPANCY_INVALID_GTIN_CHECK_DIGIT`
- `DISCREPANCY_CROSS_SOURCE_CONFLICT`
- `UNABLE_SOURCE_UNAVAILABLE`
- `UNABLE_INCOMPLETE_IDENTITY_MATCH`
- `UNABLE_INCONCLUSIVE_RESULT`
- `UNABLE_UNSUPPORTED_CATEGORY`
- `UNABLE_OUTSIDE_PILOT_SCOPE`
- `UNABLE_NAME_SEARCH_CANDIDATES_ONLY`

Safety reason codes:
- `SAFETY_ACTIVE_ALERT_MATCHED`
- `SAFETY_NO_MATCHING_ALERT_IN_CHECKED_INDEX`
- `SAFETY_SOURCE_UNAVAILABLE`
- `SAFETY_CHECK_INCONCLUSIVE`

Legacy adapter mapping (for transition): `item_verified` -> `authentication_confirmed`; `documentary_match` -> `registration_verified`; `discrepancy_detected` -> `likely_counterfeit` or `number_problem` by detail; `unable_to_verify` -> `unverified_no_record|unverified_registry_unavailable|inconclusive_result` as applicable.

## 8. Edge Cases

- **No number + no barcode + no useful name**: `Unable to verify` (`UNABLE_INCOMPLETE_IDENTITY_MATCH`).
- **Barcode only, valid check digit, no resolver/auth**: run C syntax + D5 if batch/product clues exist; outcome usually `Unable to verify` / documentary-limited unless configured resolver provides identity.
- **Barcode only, invalid check digit**: `Discrepancy detected`.
- **Batch omitted on batch-specific recall** (`PO-DEC-06`): keep `active_safety_alert` possible at product/brand scope per decision; default recommendation is product-scope alert with explicit "batch not confirmed" banner unless alert is provably batch-only.
- **Partial source miss** (coverage not complete): never `Discrepancy detected` for absence alone.
- **Stale registry record (>90d)**: cannot support positive Verified/Records-match; falls to `Unable to verify` with stale-source detail.
- **Stale alert index (>14d)**: D5 becomes unavailable/inconclusive warning, not "no alert".
- **Ongoing renewal (`TD-03`)**: D1 `pending_or_unresolved` => no positive primary outcome; show pending-renewal detail.
- **Duplicate candidates / conflicting rows**: `Unable to verify` (`UNABLE_INCONCLUSIVE_RESULT`) unless deterministic disambiguation rule is satisfied.
- **Replayed/used PIN**: `Discrepancy detected` even if NRN matches.
- **Name search**: return candidates/evidence only; primary outcome remains `Unable to verify`/candidate lead.

## 9. Audit Logging

Persist per verification (`VerificationAudit` / future evidence snapshot, redacted):
- request timestamp, route/source (`scan|manual|lookup|confirm|share_recompute`), resolved category, normalized identifiers (NRN normalized; barcode/serial hashed when sensitive).
- provider evidence summaries (`NormalizedEvidenceItem` minus secrets/raw HTML).
- D1-D5 states, primary outcome, safety state, reason codes.
- policy/profile version, engine version, code version/git SHA.
- confirmation flags (`isNumberConfirmedByUser`, identity/strength confirmations).
- no raw OCR text (`TD-05`), no images, no raw phone numbers, no tokens.

## 10. Legacy Path Coexistence

| Current path | Current behavior | Phase D plan |
|---|---|---|
| `POST /api/verify` | Calls `VerificationOrchestrator` (best current path) | Keep; evolve to new engine/adapter contract behind feature flag/schema version. |
| `POST /api/scans/[id]/confirm` | Bypasses orchestrator; direct DB+`evaluateVerdict` | Delegate to orchestrator/engine or retire; remove direct `findRegistryRecord` path. |
| `GET /api/lookup` | Direct DB lookup | Deprecate or delegate to read-only evidence lookup; never positive verdict. |
| `POST /api/scans` | Gemini OCR + in-memory store | Keep OCR intake but route through shared OCR service, spend cap, Redis scan store. |
| `evaluateVerdict()` | Legacy 4-verdict + consumer adapter | Preserve as compatibility adapter until all callers migrated; new engine becomes source of truth. |
| `ShareRecord.verdict` enum | Legacy 4 values (`TD-01`) | Additive enum/payload migration; dual-write old+new then cut over. |

## 11. Test Matrix

| Area | Minimum tests |
|---|---|
| Outcome selection | one test per matrix row above; exact precedence order assertions |
| Safety independence | active recall suppresses Verified/Records-match hero; unavailable safety shows amber; safety does not erase D1-D4 evidence |
| D4 auth | valid auth + matching identity => Verified; invalid/replayed => Discrepancy; auth + mismatch => Discrepancy |
| D1 registry | valid active match; expired/inactive; ongoing_renewal pending; partial-source miss => Unable (not Discrepancy); complete-source explicit mismatch => Discrepancy |
| D2 identity | brand+product+manufacturer match; missing identity => incomplete; cross-source conflict => Discrepancy/Unable per rule |
| D3 medicine/label | 500mg vs 500mcg Discrepancy; 20mg vs 20mg/120mg Discrepancy; unparseable strength Unable; expiry passed => Discrepancy |
| D5 alerts | exact NRN+batch active match; product-wide match; batch omitted (`PO-DEC-06` case); withdrawn alert ignored; stale index unavailable; DB timeout unavailable |
| GS1 | invalid check digit Discrepancy; valid barcode-only no resolver => no false positive; DataMatrix expiry/batch conflict |
| Category classifier | `330ml` not medicine; herbal/device pilot-excluded; unclassified prompts confirmation |
| Compatibility | legacy verdict adapter maps deterministically; old share payloads still render |
| Property/fixtures | no positive outcome when required confirmation missing; no "no alert" on provider error; no absence-based discrepancy on partial source |
