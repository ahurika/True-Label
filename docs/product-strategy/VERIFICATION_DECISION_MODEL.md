# Verification Decision Model

> **Document Role:** Category-Aware, Multi-Evidence Deterministic Decision Specification  
> **Core Invariant:** Zero-AI Verdict Selection · No Unexplained Numerical Trust Scores · Safety Intelligence Evaluated Independently  
> **Cross-References:** [`EVIDENCE_TAXONOMY.md`](./EVIDENCE_TAXONOMY.md) · [`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md) · [`CONSUMER_EXPERIENCE.md`](./CONSUMER_EXPERIENCE.md)

---

## 1. Five Distinct Verification Dimensions (Not One Monolithic Question)

**[Approved Direction]** Legacy verification logic (`src/domain/verdict-engine.ts`) assumed every product carried a NAFDAC registration number and folded recall alerts, registration checks, and pack authentication into a single mutually exclusive `VerdictCode`.

The evolved TrueLabel decision engine evaluates **five separate dimensions** for every check. Under **`Safeguard D`**, each dimension carries an explicit category-specific applicability rule (**`Required`**, **`Optional`**, **`Not applicable`**, **`Unknown`**, or **`Unavailable`**) so medicine or food requirements are never misapplied to electronics or non-expiring goods:

| Dimension | Question Evaluated | Category Applicability States (`Safeguard D`) | Evaluation States (`DimensionOutcome`) |
|---|---|---|---|
| **D1. Regulatory / Certification Standing** | Is there an applicable statutory registration or standards certification record, and is it valid? | `Required` · `Optional` · `Not applicable` · `Unknown` · `Unavailable` | `valid_active` · `valid_ongoing_renewal` · `expired_or_revoked` · `confirmed_not_registered` · `not_applicable_for_category` · `unverified_partial_or_unavailable` |
| **D2. Product Identity Alignment** | Do the observed product attributes (name, brand, maker/applicant, strength, model, GTIN owner) match a known authoritative product record? | `Required` | `identity_matched` · `identity_conflict` · `record_found_pack_uncompared` · `insufficient_identity_evidence` |
| **D3. Packaging & Label Consistency** | Is the observed packaging internally consistent, structurally valid, and (where expiry applies or is printed) unexpired? | Expiry: `Required` (`medicine`/`food`/`beverage`) · `Optional` · `Not applicable` (`electronics`)<br>Strength: `Required` (`medicine`) · `Not applicable` (non-drug) | `consistent` · `pack_expired` · `structural_or_label_conflict` · `ambiguous_requires_user_choice` · `not_applicable` · `insufficient_label_data` |
| **D4. Authorised Item Authentication** | Is there authorised evidence (one-time hidden PIN API, serialized EPCIS DataMatrix, or brand-enrolled unit code) that *this physical item* is genuine? | `Optional` for documentary check; **`Required` for `Verified`** | `item_authenticated` · `code_invalid_or_replayed` · `manual_verification_available` · `not_enrolled_or_unavailable` |
| **D5. Safety Intelligence (Independent Plane)** | Is there an active recall, regulatory safety alert, or co-signed withdrawal notice matching this batch, serial, model, or product? | `Required` | **1.** `active_safety_alert` *(confirmed active match)* · **2.** `no_matching_alert_in_checked_index` *(checked, none applicable — plus `brand_safety_advisory` sub-note where brand-only)* · **3.** `safety_source_unavailable` / `safety_check_inconclusive` *(including pending `PO-DEC-06` `batch_check_required`)* |

---

## 1.1 Eight-State Provider Outcome Separation & Exact `Fail-Closed` Definition (`Safeguard A`)

> **Definition of "Fail-Closed" Across TrueLabel:** Whenever TrueLabel documentation states that a check, parser, or adapter **fails closed**, it specifies **both** system and user-facing behaviour:
> 1. **System behaviour:** Refuse to advance any unverified positive gate (`Verified`, `Records match`, or *"no recall exists"*) **and** refuse to emit an unsupported negative accusation (`Discrepancy detected` or `DO NOT USE`); record the exact typed availability/ambiguity state (`source_unavailable`, `access_denied`, `stale_data`, or `inconclusive_result`).
> 2. **User-facing behaviour:** Display a plain-language disclosure of *which specific check could not be completed and why*, preserve any independently verified findings from other dimensions truthfully, and offer an actionable recovery step (retry, disambiguate, or verified official portal handoff).

Every evidence provider adapter MUST return one of eight canonical source states so operational outages are **never** conflated with negative product findings:

| Provider State | Meaning | Effect on Primary Outcome (`D1–D4`) & Safety Plane (`D5`) |
|---|---|---|
| `positive_match` | Authoritative record/code found and aligns with queried attributes. | Advances `D1`/`D2`/`D4` toward `Records match — pack not authenticated` or `Verified` (or triggers `active_safety_alert` on `D5`). |
| `negative_match` | Authoritative record/code found and materially contradicts pack identity, license validity, or single-use PIN state. | Triggers `Discrepancy detected` with specific conflicting field citation. |
| `no_record_found` | Query succeeded cleanly and returned zero matching records. | On `D1`: triggers `Discrepancy detected` **only** if source has `coverage: 'complete'` (or guarded `user_entered_official` `not_found` per `DR-002`), else `Unable to verify`. On `D5`: sets `no_matching_alert_in_checked_index` with checked-date attribution. |
| `source_unavailable` | Timeout, network error, DB pooler failure, or `NAFDAC_LIVE_LOOKUP = false`. | **Never negative and never falsifies independent dimensions.** On required `D1`/`D2`: primary outcome resolves to `Unable to verify` (`SOURCE_UNAVAILABLE_OR_STALE`) unless another authoritative source satisfied `D1`/`D2`. On `D5`: remains an **independent safety-plane state (`safety_source_unavailable`)** — preserves `D1–D4` primary findings truthfully while displaying an explicit **`Safety check unavailable`** warning banner (never inventing a recall, never showing `DO NOT USE`, and never claiming *"No recalls exist"*). |
| `access_denied` | Missing/expired partner credentials or HTTP `401`/`403`/`429`. | **Never negative.** Identical system and user-facing degradation as `source_unavailable` above, plus operational error telemetry alert. |
| `stale_data` | Record age exceeds freshness threshold (`> 90d` registry/GS1, `> 180d` SKU template, `> 14d` alert index check). | On `D1`/`D2`: downgrades positive primary claims to `Unable to verify` with stale-record disclosure (while still warning on hard cross-product collisions). On `D5`: active historical recalls still fire `active_safety_alert`, and checked-clean results append a stale-alert-index warning (`> 14d`). |
| `unsupported_query` | Source does not support the query mode or category (e.g., name search on NRN-only iRIMS/NAPAMS, or NAFDAC lookup on `electronics`). | Treated as `Not applicable` / unqueried; zero negative inference. |
| `inconclusive_result` | Ambiguous 6-digit expiry (`131026`), unparseable drug strength, identifier-only input without pack product name, or batch-omitted match on a batch-scoped recall. | On `D1–D4`: routes to `Unable to verify` with targeted user disambiguation/completion prompt. On `D5`: sets `safety_check_inconclusive` / `batch_check_required` (`PO-DEC-06` pending) without firing an unsupported `DO NOT USE` claim. |

---

## 2. Reconciled Four-Outcome Primary Model + Hero-Overriding Safety Alert (`PO-DEC-01` & `PO-DEC-02`)

**[Approved in Principle — `PO-DEC-01` & `PO-DEC-02`]** TrueLabel separates **Safety Intelligence** from **four primary verification outcomes**, ensuring consumers receive clear documentary value without ever confusing a copied registration number or barcode with physical item authentication:

1. **Hero-Overriding Safety Alert Plane (`PO-DEC-02`):**
   - **`Safety alert`** (`D5 == active_safety_alert`) — Takes top hero priority whenever an active, provenance-verified safety notice matches. **Suppresses positive primary hero badges (`Verified` and `Records match — pack not authenticated`)** so a recalled authentic product never displays a reassuring positive hero badge alongside a `DO NOT USE` warning. Underlying registration, identity, and authentication findings remain preserved inside *"What we checked"*.
2. **Four Mutually Exclusive Primary Verification Outcomes (`PO-DEC-01` — shown as primary hero when `D5 != active_safety_alert`):**
   - **`Verified`** (`item_verified`)
   - **`Records match — pack not authenticated`** (`documentary_match`)
   - **`Discrepancy detected`** (`discrepancy_detected`)
   - **`Unable to verify`** (`unable_to_verify`)

```mermaid
flowchart TD
    In["Normalized Pack Observations + Deterministic Category Profile + 8-State Provider Evidence"] --> D5Check["Evaluate Independent D5: Safety Intelligence Plane"]
    In --> D14Check["Evaluate Primary Plane: D1 (Regulatory), D2 (Identity), D3 (Label/Expiry), D4 (Item Auth)"]

    D14Check --> GateDisc{"Any Material Conflict (negative_match) in D1, D2, D3, or D4?"}
    GateDisc -- "Yes" --> OutDisc["Primary Outcome: Discrepancy detected"]
    GateDisc -- "No" --> GateVer{"D4 Item Auth Valid & Current + D2 Matched + Applicable D1/D3 Satisfied?"}
    GateVer -- "Yes" --> OutVer["Primary Outcome: Verified"]
    GateVer -- "No" --> GateDoc{"D2 Identity Matched + Applicable D1 Active/Renewal + D3 Consistent/Unexpired (D4 Not Authenticated)?"}
    GateDoc -- "Yes" --> OutDoc["Primary Outcome: Records match — pack not authenticated (Permanent Copied-Identifier Warning)"]
    GateDoc -- "No (Missing/stale/unavailable/ambiguous D1–D4 evidence)" --> OutUnv["Primary Outcome: Unable to verify (Distinguishes Missing Evidence From Negative Finding)"]

    D5Check -->|"1. Confirmed Active Match"| S1["HERO OVERRIDE (PO-DEC-02): Display Safety alert Hero, Suppress Positive Hero Badges, Preserve D1–D4 in Details"]
    D5Check -->|"2. Checked — No Applicable Alert"| S2["Render Primary D1–D4 Outcome Hero + Disclose Checked Safety Source & Freshness Date"]
    D5Check -->|"3. Safety Source Unavailable / Inconclusive"| S3["Independent Safety State: Display Explicit 'Safety check unavailable' Banner + Preserve D1–D4 Primary Outcome Truthfully (No Invented Recall, No 'No Recall' Claim)"]
```

---

## 3. Exact Eligibility Rules for Each Outcome

### 3.1 `Verified` (`item_verified`) — Physical Item Authentication Gate
Returned as the underlying `D1–D4` primary outcome **only** when all five `D1–D4` conditions pass:
1. **Authorised Item-Level Authentication Passed (`D4 == item_authenticated`):** The physical item passed an authorised item-level authentication mechanism (contracted MAS PIN API, OEM serialized gateway, SON PAM API, or GS1 `Scan2Verify` EPCIS check) that is valid, applicable, first-use/non-replayed, and real-time (`0s` cache).
2. **Product Identity Matched (`D2 == identity_matched`):** Pack `productName` (plus unit-exact `strength` for `medicine`, or `modelNumber` for `electronics`) matches a trusted non-user source (`Rank 1–5`).
3. **Applicable Regulatory Standing Satisfied (`D1`):** Where `D1` is `Required`, an active (or disclosed `ongoing_renewal`) fresh (`<= 90d`) record matches; where `Not applicable` (`electronics`), zero conflicts exist.
4. **Packaging & Expiry Valid (`D3`):** Zero structural conflicts; if expiry is `Required` or printed on the pack, it is unambiguously unexpired against server UTC time.
5. **Zero Registration/Barcode/QR/OCR Shortcut:** A registration number, 1D barcode, static QR code, OCR read, or unserialized record match **never** qualifies for `Verified`.
- **Interaction With Independent Safety Plane (`D5`):**
  - If `D5 == active_safety_alert`: Positive `Verified` hero badge is **suppressed** (`PO-DEC-02`); top hero renders `Safety alert` while *"What we checked"* preserves that the item code and registration record matched.
  - If `D5 == safety_source_unavailable`: Primary outcome remains `Verified` (`D1–D4` is **not** falsely downgraded to *"pack not authenticated"*), AND a mandatory **`Safety check unavailable`** caution banner renders immediately above the primary outcome card advising that recall records could not be checked during this scan.

### 3.2 `Records match — pack not authenticated` (`documentary_match`) — Honest Documentary Alignment
**[Approved in Principle — `PO-DEC-01`]** Delivers immediate consumer value on non-serialized products without requiring `Family D` item authentication or falsely claiming physical genuineness:
1. **Eligibility:** Zero discrepancies in `D1–D4`; `D2 == identity_matched` (usable pack `productName` + matching unit-exact `strength` where `Required` + non-conflicting maker/applicant); applicable `D1` regulatory record is `valid_active` or `valid_ongoing_renewal` and fresh (`<= 90d`, including guarded `user_entered_official` handoff matches attributed as *"Based on the NAFDAC result you entered on [date]"* per `DR-002`); `D3` has no expiry or structural failure; and `D4` has **not** authenticated the physical unit (`not_enrolled_or_unavailable` or `manual_verification_available`).
2. **Mandatory Permanent Caveat & Visual Separation:** Must use distinct neutral-positive documentary styling (never sharing `Verified`'s badge icon, colour token, or wording) and permanently display:
   > *"Available registration and label records match what is printed on this pack. Registration numbers, barcodes, and packaging details can be copied onto another pack, so this check does not authenticate the physical item inside."*

### 3.3 `Discrepancy detected` (`discrepancy_detected`) — Material Conflict
Triggered only by affirmative `negative_match` evidence (never by `source_unavailable`, `access_denied`, or missing optional fields):
1. Identifier (`NRN`, `GTIN`, `MANCAP`, `NCC ID`) belongs to a different product name, brand, category, physical manufacturer, or Nigerian `applicant`.
2. Medicine clinical strength differs in number, unit, or component count (`500mcg` vs `500mg`, `1500mg` vs `500mg`, `20mg` vs `20mg/120mg`).
3. Regulatory record is `expired`, `inactive`, `suspended`, or `revoked` (distinct from `ongoing_renewal`).
4. Confirmed absence from a `coverage: 'complete'` register or guarded user-confirmed official register lookup (`DR-002`).
5. Invalid GTIN Modulo-10 check digit, impossible date chronology (`MFG > EXP`), DataMatrix-vs-label contradiction, or `invalid_code` / `already_verified` replay from an authorised `Family D` server.

### 3.4 `Unable to verify` (`unable_to_verify`) — Missing, Stale, Ambiguous, or Unavailable Evidence
Explicitly distinguishes **lack of sufficient evidence** from a negative finding across four sub-states:
- `RECORD_FOUND_PACK_UNCOMPARED`: Identifier-only lookup (`A1-7128` without pack product name) found an official record; displays official details so the consumer can compare or enter their pack name.
- `PARTIAL_COVERAGE_OR_HANDOFF_AVAILABLE`: Not in TrueLabel's partial local seed; offers `OfficialCheckCard` handoff without implying non-registration.
- `AMBIGUOUS_OR_PILOT_EXCLUDED`: Unconfirmed category ambiguity (`PO-DEC-05`), unconfirmed 6-digit expiry (`131026`), unparseable strength, name-only lookup, or category currently held outside the initial pilot (`herbal`, `device`, `sachet water`).
- `SOURCE_UNAVAILABLE_OR_STALE`: Database/provider outage (`source_unavailable`, `access_denied`) or `stale_data` (`> 90d`).

---

### 3.5 Safety Alert Matching, Three-State Availability & Hero Override (`PO-DEC-02` & `PO-DEC-06`)

#### A. Three Mandatory Safety Availability States
Every verification response MUST classify `D5` into one of three explicit states:

| Safety Plane State | Trigger Condition | Hero & Primary Outcome Interaction (`PO-DEC-01` & `PO-DEC-02`) | Required Consumer Copy & Evidence Disclosure |
|---|---|---|---|
| **1. Confirmed active matching safety alert** (`active_safety_alert`) | Active (`alertStatus == 'active'`), provenance-verified alert matches exact batch/serial OR explicit product-wide recall (`isProductWideRecall == true`). | **Suppresses positive primary hero badges** (`Verified` and `Records match — pack not authenticated`). Renders top **`Safety alert`** hero; preserves underlying `D1–D4` findings in *"What we checked"*. | Cites issuing authority, alert number, matched batch/product, severity, and official action (*do not use / follow recall notice*). |
| **2. Successfully checked source with no applicable alert found** (`no_matching_alert_in_checked_index`) | Safety index query succeeded (`available` / `cached`) with zero matching active product/batch alerts *(includes optional non-alarmist `brand_safety_advisory` chip if another product/batch of the brand had a notice)*. | Primary `D1–D4` outcome renders normally as the hero card. | *"Checked against [Source Name] (last updated [date]) — no matching safety alert found."* (Appends stale-index warning if `lastCheckedAt > 14 days`; never claims *"product is proven safe"*.) |
| **3. Safety source unavailable or inconclusive** (`safety_source_unavailable` / `safety_check_inconclusive`) | Alert DB/provider returned `source_unavailable` / `access_denied`, OR product matched a batch-specific recall while pack batch was omitted/unreadable (`batch_check_required`, pending `PO-DEC-06`). | **Remains an independent safety-plane state.** Does **not** alter or falsify the underlying `D1–D4` primary outcome (unless `D1–D4` *also* failed due to a shared Neon DB outage, in which case `D1–D4` independently resolves to `Unable to verify`). Renders a visible **`Safety check unavailable`** (or batch-prompt) caution strip directly above the primary outcome card. | • **Never** invents an active recall.<br>• **Never** displays unsupported `DO NOT USE`.<br>• **Never** claims that no active recall exists.<br>• States: *"Safety recall check unavailable — TrueLabel could not check safety alerts during this scan."* |

#### B. Seven Alert-Matching Criteria
Every safety alert evaluation must enforce seven structured criteria so weak or ambiguous matches **never** trigger an unjustified high-confidence `DO NOT USE` warning:

| Criterion | Mandatory Rule |
|---|---|
| **1. Source Authority** | `official_regulatory` / `official_certification` (`NAFDAC`, `FCCPC`, `SON`, `NCC`) or human-co-signed `manufacturer_supplied` withdrawal notice (`validateAlertProvenance` passed). |
| **2. Source Freshness & Availability** | Checked index freshness disclosed (`14-day` threshold). If alert storage/source returns `source_unavailable`, UI displays *"Safety alert source could not be reached"* — **never** *"No safety alerts found"*. |
| **3. Product Identity Precision** | Name matching requires **both** brand alignment and specific product/variant core-token match (single generic nouns such as *"Paracetamol"* or *"Water"* never match across brands). |
| **4. Batch / Lot / Serial Specificity** | • **Exact batch/serial match** OR **explicit product-wide ban/recall** (`all batches recalled`) -> triggers full **`Safety alert`** hero override.<br>• **Brand-only match** (or non-matching batch on a batch-specific alert) -> renders non-alarmist **`Brand safety advisory`**.<br>• **Product matches a batch-specific recall while user's pack batch is omitted/unreadable:** Must **not** fire an unjustified `DO NOT USE` certainty claim (`PO-DEC-02`); exact UX prompt (*"Recall check — enter batch number"*) is tracked under **`PO-DEC-06` (`Status: pending` PO confirmation before Phase D/E.1)**. |
| **5. Matching Confidence** | Low-confidence OCR batch reads prompt instant visual confirmation of the batch characters printed on the pack alongside the alert details. |
| **6. Alert Severity** | Preserves official severity class (`Class I / Critical Hazard`, `Falsified Batch Warning`, `Quality Withdrawal`, ` Precautionary Advisory`) verbatim from the source notice. |
| **7. Alert Lifecycle Status** | Only `active` alerts trigger hero overrides; `withdrawn`, `resolved`, `expired`, or `superseded` notices are retained for historical audit only and excluded from active alarms. |

---

## 3.6 Legacy `Verdict` Enum Compatibility, Ambiguous Mappings & Evidence-Backed Language (`PO-DEC-01`, `PO-DEC-04`, `Safeguard E`)

Read-only inspection of `prisma/schema.prisma:55–60, 209, 261`, `src/domain/types.ts:23–40`, and `src/domain/verification/types.ts:6–21` confirms **three existing outcome/status layers** that must map deterministically without silent data corruption:

| Phase B.2 Primary Outcome / Safety Plane | Current Domain `VerdictCode` (`src/domain/types.ts`) | Current Audit `OverallVerificationState` (`verification/types.ts`) | Legacy Prisma `enum Verdict` (`schema.prisma:55–60`) | Legacy Read → New Mapping (`GET /api/shares/[token]`) | Allowed Evidence-Backed Consumer Claim (`Safeguard E`) | Prohibited Claim |
|---|---|---|---|---|---|---|
| **Independent Safety Plane: Active `Safety alert`** *(hero override)* | `safety_alert` / `alert_match` | *(Orthogonal to `RegistryVerificationState`)* | `alert` *(see `DB-AMB-01`)* | Recomputes both `D5 = active_safety_alert` **and** underlying `D1–D4` primary outcome from `confirmedInputs`. | *"Matches official [Authority] recall/alert [Alert No.] for [Batch/Product]. Underlying record check: [D1–D4 detail]."* | *"Every unit of this brand is fake."* |
| **1. `Verified`** (`item_verified`) | `authentication_confirmed` | `AUTHENTICITY_CONFIRMED` | **No distinct legacy literal** *(collides with `registered_matches` unless extended — see `DB-AMB-02`)* | **Never** inferred from legacy `registered_matches`; requires additive `item_verified` enum value + `D4` provenance. | *"Unique item code confirmed by [Authorised Provider], and label details match [Source] records."* | *"100% chemically pure / lab-tested safe."* |
| **2. `Records match — pack not authenticated`** (`documentary_match`) | `registration_verified` / `registry_match` | `REGISTERED` + `AUTHENTICITY_UNCONFIRMED` | `registered_matches` *(legacy)* / `documentary_match` *(additive)* | Legacy `registered_matches` maps **100% to `Records match — pack not authenticated`** (never `Verified`). | *"Product details match [Source] record [ID]. Identifiers can be copied; physical item not authenticated."* | *"Verified"*, *"Genuine"*, *"Authentic"*, *"Original"*. |
| **3. `Discrepancy detected`** (`discrepancy_detected`) | `suspicious_discrepancy` / `registration_discrepancy` | `REGISTRATION_MISMATCH` / `EXPIRED_REGISTRATION` / `SUSPICIOUS` | `number_problem` *(legacy)* / `discrepancy_detected` *(additive)* | Legacy `number_problem` maps to `Discrepancy detected` (exact conflict recomputed from `confirmedInputs`). | *"[Specific field] on pack conflicts with [Source] record [ID] ([exact difference])."* | *"Confirmed counterfeit"* (unless quoting an official alert title). |
| **4. `Unable to verify`** (`unable_to_verify`) | `could_not_verify` / `could_not_confirm` / `service_unavailable` | `NOT_FOUND` *(partial)* / `SOURCE_UNAVAILABLE` / `INSUFFICIENT_INFORMATION` | `could_not_confirm` *(legacy)* / `unable_to_verify` *(additive — see `DB-AMB-03`)* | Legacy `could_not_confirm` maps to `Unable to verify` + structured sub-reason (`SOURCE_UNAVAILABLE` vs `PARTIAL_COVERAGE_MISS`). | *"Available evidence could not confirm this pack ([exact missing/stale/unavailable reason]). This is not a negative finding."* | *"Unregistered"*, *"72% trust score"*, *"No recalls exist"* (when alert check failed). |

> **Ambiguous Database Mappings Requiring Explicit Phase D.1 Approval (`EVIDENCE_DATA_MODEL.md` §3.2):**
> - **`DB-AMB-01`:** Because `ShareRecord.verdict` is a single non-nullable `Verdict` column, storing an active recall alongside an underlying `D1–D4` outcome requires explicit approval of the two-column representation (`verdict` storing the 4-state primary outcome + additive `safetyAlertState` column storing the 3-state safety plane, vs. writing `alert` into `verdict` for legacy analytics compatibility).
> - **`DB-AMB-02`:** Legacy `registered_matches` rows must never map forward to `Verified`; `item_verified` must be added before any `Family D` API is enabled.
> - **`DB-AMB-03`:** Collapsing domain `service_unavailable` and `could_not_verify` into `Unable to verify` requires preserving `reasonCodes` so operational outages stay separable from partial-coverage misses.

---

## 4. Category-Specific Decision Tables

### Table 4.1: Human Pharmaceutical Medicines (`medicine` — Initial Pilot)
*Mandatory fields for identity match: `registrationNumber` + `productName` + unit-aware `strength` (`Required` when dosage form carries strength). (`herbal` and `device` held outside pilot per `PO-DEC-03`.)*

| NAFDAC Record (`D1`) | Identity + Unit Strength (`D2`) | Pack Label & Expiry (`D3`) | MAS / Serial Auth (`D4`) | Safety Alert (`D5`) | Hero Displayed (`PO-DEC-01` & `02`) | Underlying Primary Outcome |
|---|---|---|---|---|---|---|
| Active / Renewal | Matched (`20mg/120mg`) | Unexpired & consistent | **Live API `authenticated`** | None | **`Verified`** | `Verified` |
| Active / Renewal | Matched (`20mg/120mg`) | Unexpired & consistent | Not enrolled / Manual SMS only | None | **`Records match — pack not authenticated`** *(+ copied-number warning + SMS guide if MAS pack)* | `Records match — pack not authenticated` |
| Active / Renewal | **Strength mismatch (`500mcg` vs `500mg`)** or wrong drug name | Any | Any | None | **`Discrepancy detected`** | `Discrepancy detected` |
| **Expired / Revoked** | Matched | Unexpired pack | Not enrolled | None | **`Discrepancy detected`** (Expired license) | `Discrepancy detected` |
| Active | Matched | Unexpired | Live API **`already_verified`** | None | **`Discrepancy detected`** (Replayed PIN) | `Discrepancy detected` |
| Active | Matched | Unexpired | Live API `authenticated` | **Active Batch Recall** | **`Safety alert` (Positive hero suppressed; auth/reg match shown in details)** | `Verified` *(suppressed in hero per `PO-DEC-02`)* |
| Partial DB miss | N/A | Valid syntax | Not enrolled | None | **`Unable to verify`** (Shows Greenbook `OfficialCheckCard`) | `Unable to verify` |

### Table 4.2: Packaged Food & Bottled/Canned Beverages (`food`, `beverage` — Initial Pilot)

| NAFDAC Record (`D1`) | Name & Maker + Optional GTIN (`D2`) | Pack Expiry & Barcode (`D3`) | Brand Serial Auth (`D4`) | Hero Displayed (`PO-DEC-01` & `02`) | Key UX Disclosure |
|---|---|---|---|---|---|
| Active | Name & Maker match | Unexpired, valid GTIN | Live brand API `authenticated` | **`Verified`** | Item code + NAFDAC record confirmed |
| Active *(local DB or user NAPAMS entry)* | Name & Maker match | Unexpired, valid/no GTIN | None (standard retail pack) | **`Records match — pack not authenticated`** | Permanent copied-number warning (+ user-entry date label if via NAPAMS handoff) |
| Active | **Wrong product or wrong maker** | Any | None | **`Discrepancy detected`** | Number belongs to a different product/producer |
| Active | Name & Maker match | **Invalid GTIN check digit** | None | **`Discrepancy detected`** | Printed barcode fails GS1 check-digit validation |
| User NAPAMS `not_found` (exact box ticked) | N/A | Any | None | **`Discrepancy detected`** | Attributed strictly as user's NAPAMS report (`DR-002`) |
| Active | **Pack `productName` omitted** (NRN-only lookup) | N/A | None | **`Unable to verify`** (`RECORD_FOUND_PACK_UNCOMPARED`) | Displays official record for visual pack comparison |

### Table 4.3: Electronics & Electrical Products (`electronics` — Future Wave 3)
*Applicability (`Safeguard D`): NAFDAC NRN = `Not applicable`; Shelf-life Expiry = `Not applicable` (evaluated only if `EXP` printed, e.g., batteries).*

| SON / NCC Record (`D1`) | GTIN / Brand / Model (`D2`) | Rating & Barcode (`D3`) | OEM Serial / SON PAM (`D4`) | Hero Displayed |
|---|---|---|---|---|
| Applicable cert active (or N/A) | Model & GS1/OEM brand match | Valid GTIN, plausible ratings | **Live OEM / PAM API `authenticated`** | **`Verified`** |
| Applicable cert active | Model & GS1/OEM brand match | Valid GTIN | Manual PAM handoff or none | **`Records match — pack not authenticated`** |
| N/A or Unchecked | **GS1 GTIN owned by unrelated company** | Valid check digit | None | **`Discrepancy detected`** |
| **NCC / SON cert revoked or belongs to different model** | Conflict | Any | Any | **`Discrepancy detected`** |
| Unchecked (no local record yet) | Valid GTIN syntax only (`structure_valid`) | No conflict | None | **`Unable to verify`** (`PARTIAL_COVERAGE_OR_HANDOFF_AVAILABLE`) |

---

## 5. Cross-Cutting Edge-Case Rules

1. **Conflicting Authoritative Sources:** If two `Rank 1–3` sources conflict on the same identifier (e.g., Greenbook and iRIMS report materially different products for the same NRN, or GS1 GTIN ownership contradicts an enrolled manufacturer claim), the engine **never picks a winner silently**—it elevates to `Discrepancy detected` (`CROSS_SOURCE_CONFLICT`, preserving existing `verification-orchestrator.ts:411-425` protection) and displays both source records.
2. **Stale Data (`> 90d` registry / `> 180d` catalogue):** Stale records **can** still flag an obvious cross-product collision (e.g., a beverage registration number printed on an antibiotic carton, accompanied by the record's `lastVerifiedAt` date), **cannot** grant `Verified`, and trigger a stale-source refresh warning.
3. **Internal Confidence vs. Consumer Outcomes (No Mystery Scores):**
   - Internal numeric scores exist strictly for **engineering mechanics**: (a) Vision OCR per-field read confidence (`0.0–1.0`) to decide when to highlight an input field for user review, and (b) normalized token/Levenshtein string similarity (`0.0–1.0`) inside `matchIdentity()` against calibrated thresholds (`>= 0.70` brand, `>= 0.60` entity, core-token containment for product names).
   - **Prohibition:** TrueLabel must **never** combine evidence families into a heuristic weighted sum (e.g., *"40 pts NAFDAC + 20 pts Barcode + 15 pts Font = 75% Trust Score"*). Weighted scores allow three weak, easily copied signals to masquerade as authenticity and obscure missing critical checks.

---

## 6. Six Foundational Explanations (Why the Model Refuses Shortcuts)

Every engineer and copywriter working on TrueLabel must uphold these six truths:

1. **Why "No registry match" does not automatically mean counterfeit:** TrueLabel's local database may have partial coverage, a newly approved product may not yet be synced, OCR may have misread `0` as `O` or `8` as `B`, or the product category (such as general electronics or non-biocide household goods) may not require NAFDAC registration at all.
2. **Why a matching registration number does not prove physical authenticity:** Registration numbers are public strings printed on millions of legitimate packs. Counterfeiters copy real, active NAFDAC numbers verbatim onto fake packaging. A number match proves the *product line is registered*, never who filled the specific pack.
3. **Why a barcode (GTIN) can be copied:** Standard 1D EAN/UPC barcodes and static QR codes are identical across every unit of a SKU. Photocopying a genuine label reproduces a 100% valid Modulo-10 GTIN that resolves to the real brand owner in GS1.
4. **Why a matching product image or clean label does not prove authenticity:** Modern commercial printing reproduces colours, logos, and typography accurately; conversely, genuine Nigerian packs exposed to heat, humidity, or rough transit often have scuffed ink. Visual appearance alone is neither necessary nor sufficient proof.
5. **Why manufacturer claims must not be presented as independent regulatory evidence:** A brand or importer enrolling a product in TrueLabel Business can authoritatively attest to its own SKU catalogue and serial numbers, **not** to whether NAFDAC, SON, or NCC granted statutory market approval. Manufacturer assertions and statutory records must remain visually and architecturally distinct.
6. **Why a safety warning does not automatically mean a product is counterfeit:** Regulators and legitimate manufacturers regularly recall 100% authentic batches due to manufacturing defects, stability/potency drift, packaging mix-ups, raw-material contamination, or battery overheating. Consumers need urgent hazard instructions (*do not consume / return batch*), without inaccurate legal accusations about counterfeiting unless the official notice specifically identifies a falsified batch.
