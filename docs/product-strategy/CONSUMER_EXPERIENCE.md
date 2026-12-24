# TrueLabel Consumer Product Experience Specification

> **Document Role:** End-to-End Consumer UX Flows, Screen Hierarchy, Copy Governance & Visible-vs-Internal Logic Boundary  
> **Design System Baseline:** Evidence-First Clarity v2 (`design-system/` · `DM Sans` · 8-pt grid · `>= 44px` touch targets · max one filled primary button per screen)  
> **Cross-References:** [`PRODUCT_REQUIREMENTS.md`](./PRODUCT_REQUIREMENTS.md) · [`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md) · [`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md)

---

## 1. UX Philosophy: Simple Surface Over Multi-Source Depth

**[Approved Direction]** A shopper standing in a pharmacy aisle or open market stall has 10–20 seconds of attention. They should never be asked:
- *"Is this product regulated by NAFDAC, SON, or NCC?"*
- *"Which MAS provider shortcode does this medicine use?"*
- *"Do you understand that our dataset has partial coverage?"*

TrueLabel absorbs institutional complexity behind **exactly two primary entry paths**, determines applicable checks automatically from what is scanned or typed, interrupts for confirmation **only** when an ambiguity would change the outcome, and explains every result in plain sentence-case English (`en`) or native-reviewed Nigerian Pidgin (`pcm`).

```mermaid
flowchart TD
    Home["Home Screen: Know what you're buying."]
    Home -->|"Primary Filled CTA"| Path1["Path 1: Scan a product (/scan/capture)"]
    Home -->|"Secondary Outlined CTA"| Path2["Path 2: Enter product details manually (/review/enter)"]

    Path1 --> Compress["Client Image Compression (<500KB) + Barcode Pre-Decode"]
    Compress --> Reading["Automatic Extraction, Category Classification & Multi-Source Check (/scan/reading)"]
    Reading -->|"OCR Failed / Unreadable"| Recovery["Inline Recovery: Retake Photo OR Pre-Filled Manual Entry"]
    Reading -->|"Success"| Result["Unified Result & Evidence Screen (/result)"]

    Path2 -->|"Accepts any identifier (NRN, GTIN, Model, Serial) OR Product/Brand Name"| Result

    Result -->|"Only if 6-digit expiry ambiguous or low-confidence conflict"| InlineFix["Inline Disambiguation / Edit Details (No Re-Typing Known Fields)"]
    InlineFix --> Result
    Result -->|"Partial local miss & verified official register applies"| Handoff["Guided Official Portal Handoff Card (Copy -> Open -> Optional Report Result)"]
    Handoff --> Result
    Result --> Share["30-Day Read-Only Share Receipt (/shares/[token])"]
    Result --> Report["Category-Aware Suspicious Product Report (/report)"]
```

---

## 2. Screen-by-Screen Experience Specification

### 2.1 Home Screen (`/`)
- **Purpose:** Establish immediate clarity of purpose and route the user into one of the two entry paths in one tap.
- **Content Hierarchy:**
  1. **Tagline / Eyebrow:** *Know what you're buying.*
  2. **Headline:** *Before you buy, check the pack.*
  3. **Supporting Copy:** Plain explanation covering food, water, medicines, cosmetics, electronics, and household products—without claiming physical lab testing.
  4. **Primary Filled Button (`64 px`):** **Scan a product** (`/scan/capture`)
  5. **Secondary Button (`56 px`):** **Enter product details manually** (`/review/enter`)
  6. **Quiet Footer Link:** *How TrueLabel works* (`/how-it-works`) + concise documentary boundary reminder.
- **Constraint:** No third entry button, no login gate, no agency selector.

### 2.2 Path 1 — Initial Scan Screen (`/scan/capture`)
- **Capture Mechanics:**
  - Opens rear camera viewfinder (`facingMode: 'environment'`) with file-picker upload fallback for gallery photos or low-memory browsers.
  - **Primary slot:** Front label / main identifier (required to start).
  - **Optional supplementary slots (non-blocking):** Back / ingredients / rating plate; Batch / expiry / scratch-or-PAM mark.
  - Runs passive client-side barcode/DataMatrix detection when supported by the device browser so GTIN/GS1 AIs are captured with 100% digit fidelity alongside the photo.
- **Escape Hatch:** One-tap *Type details manually instead* link directly beneath the capture control.

### 2.3 Verification Progress & Automatic Classification (`/scan/reading`)
- **Behaviour:** Immediately compresses image(s) (`< 500 KB`), posts to extraction, infers the product category automatically, runs `POST /api/verify`, and transitions directly to `/result`.
- **Progress Feedback (`aria-live="polite"`):**
  1. *Preparing image on your device...*
  2. *Reading printed product details and codes...*
  3. *Checking applicable product, regulatory, and safety records...*
- **Zero Artificial Delays:** Stages advance as actual network promises resolve.

### 2.4 Path 2 — Adaptive Manual Entry Screen (`/review/enter`)
- **Design Principle:** Accept the minimum information the consumer actually has in front of them—never require every field, and never use internal regulatory terminology.
- **Unified Input Design:**
  1. **Code or Number printed on pack (Optional if name entered):** Single smart field accepting a NAFDAC number (`A1-7128`, `B4-0953`), barcode digits (`615...`), SON MANCAP/PAM number, NCC approval code, or model/serial number—auto-detecting identifier type by format while allowing plain text.
  2. **Product name & brand (Optional if code entered; recommended for full comparison):** Plain inputs (*Product name on pack*, *Brand or maker*).
  3. **Collapsible "More printed details (expiry, batch, strength, authentication PIN)":**
     - *Expiry or best-before date* and *Batch / lot code*.
     - Dynamically reveals *Medicine strength (e.g. 500mg, 20mg/120mg)* and optional *Scratch-off PIN* **only** when the user indicates or types a medicine (never showing MAS PIN fields on food, water, cosmetics, or electronics).
- **Pre-Population Rule (`Edit what we read`):** When reached from `/result` to correct an OCR read, every extracted field is pre-filled from `PackSessionData` so the user edits only the misread character.

### 2.5 Deterministic Category Confirmation & Targeted Disambiguation (`PO-DEC-05`)
TrueLabel does **not** interpose a mandatory confirmation wall when deterministic evidence is clear, **and** it never allows an AI category guess to silently waive regulatory checks:
1. **Ambiguous Category Confirmation Gate (`PO-DEC-05`):** When no reliable DB match (Tier 1) or statutory identifier syntax/context (Tier 2) establishes the category—for example, an unnumbered pack with multiple plausible categories or an AI suggestion that would exempt the pack from NAFDAC checks—TrueLabel prompts the consumer to confirm the category (*"What kind of product is this?"*) **before** applying category-specific regulatory rules. Units like `ml` never auto-classify a product as medicine.
2. **Inline Category Switcher on `/result`:** Every result screen displays an accessible inline pill (`Checked as: Medicine · Change`) allowing one-tap category correction and instant deterministic re-evaluation without re-scanning.
3. **Ambiguous 6-Digit Date (`131026`):** Plain-word prompt (*"The expiry code 131026 can mean two dates. Which one matches the pack: 13 Oct 2026 or 26 Oct 2013?"*) with `[today - 5y, today + 10y]` pre-selected (`DR-003`).
4. **Identifier-Only Lookup (`RECORD_FOUND_PACK_UNCOMPARED`):** Displays the matched official record and offers a one-field inline input (*"Enter the product name printed on your pack to finish comparing"*).
5. **Low-Confidence OCR on a Discrepant Field:** Highlights uncertain OCR characters with a one-tap *Fix misread text* trigger.

---

## 3. Result Screen Information Architecture (`/result` — `PO-DEC-01` & `PO-DEC-02`)

Every result screen renders sections in a strict, predictable **top-to-bottom safety priority order**:

| Priority Order | UI Block | When Shown | Purpose, Hero Suppression & Content |
|---|---|---|---|
| **1** | **Expired Pack Warning Banner** | Printed pack expiry is unambiguously in the past (`server UTC`), or date is ambiguous (`131026` picker). | Immediate health warning (*"Expired on 13 Oct 2026 — checked on [server date]. Do not consume or use expired products."*) above all other cards. *(Never shown as failed condition where expiry is `Not applicable`, e.g., electronics without printed `EXP`.)* |
| **2** | **Safety Plane Banner (`Safety alert` Hero Override OR `Safety check unavailable` Notice — `PO-DEC-02`)** | Shown when `D5 == active_safety_alert`, `D5 == safety_source_unavailable` / `safety_check_inconclusive`, or `brand_safety_advisory`. *(Hidden as a top banner when `D5 == no_matching_alert_in_checked_index`, which appears cleanly in Block 6.)* | • **State 1 (`active_safety_alert`):** **Suppresses positive primary hero badges (`Verified` and `Records match — pack not authenticated`)** so a recalled authentic item never displays a positive hero alongside `DO NOT USE`. Explains issuing authority, alert number, matched batch/product, and severity while preserving `D1–D4` findings in Block 6.<br>• **State 3 (`safety_source_unavailable` / `safety_check_inconclusive`):** Renders a distinct, non-alarmist **`Safety check unavailable`** caution banner (*"TrueLabel could not check recall and safety alerts during this scan"*) — **never** inventing an active recall, **never** displaying `DO NOT USE`, **never** claiming *"no recall exists"*, and **preserving** the underlying Block 3 primary outcome findings below it. *(Brand-only matches render a non-alarmist `Brand safety advisory` chip; batch-omitted matches follow pending `PO-DEC-06`.)* |
| **3** | **Primary Verification Outcome Card (`VerdictSlip` — `PO-DEC-01`)** | Shown as hero when `D5 != active_safety_alert` *(or shown if `Discrepancy detected` accompanies an alert)*. | Displays one of **four distinct primary outcomes** (never visually confusing #1 and #2):<br>1. **`Verified`** — Physical item passed an authorised item-level authentication mechanism + identity & applicable regulatory checks.<br>2. **`Records match — pack not authenticated`** — Product identity and applicable regulatory records match, with **permanent copied-identifier warning** (*identifiers and packaging details can be copied; physical item not authenticated*).<br>3. **`Discrepancy detected`** — Cites the exact conflicting field and evidence.<br>4. **`Unable to verify`** — Explains clearly what evidence was missing, unavailable, stale, ambiguous, or outside the initial pilot, explicitly stating this is **not** a negative finding. |
| **4** | **Category & Evidence Attribution Bar** | **Always shown** (category pill) + conditional source attribution pill. | Shows `Checked as: [Category] · Change` (`PO-DEC-05`), plus *"Based on the NAFDAC result you entered on [date]"* (`DR-002`) or *"Product record supplied by [Verified Brand Owner]"* where applicable. |
| **5** | **Primary Next-Action Card** | Conditional on gap remaining. | • `OfficialCheckCard` (3-step Copy -> Open official register in new tab -> *I have the result* sheet; matching entries resolve to `Records match — pack not authenticated` with user-entry attribution).<br>• Manual MAS SMS guidance card when a participating medicine scratch panel is detected without live API.<br>• Mandatory pharmacist notice on all `medicine` checks. |
| **6** | **"What we checked" Evidence Breakdown (`Safeguard E`)** | **Always shown.** | Scannable rows across the 5 Evidence Families showing exact status (`Matched`, `Conflict`, `Not applicable`, `Not checked`, `Source unavailable`), source name, and checked date. On the Safety row, explicitly distinguishes: (1) *Active recall matched*, (2) *Checked against [Source] (updated [date]) — no matching alert found*, and (3) *Safety check unavailable — alert source could not be reached* (**never** claiming *"no recall exists"* when unreachable), while preserving underlying `D1–D4` matches whenever an active `Safety alert` suppressed the positive hero badge. |
| **7** | **"What we read from the pack"** | **Always shown.** | Displays `NumberPlate` (`32 px`) and `SpecRow` list (`Brand`, `Product name`, `Manufacturer`, `Applicant / holder` [distinct], `Category`, `Strength` / `Model`, `Batch`, `Expiry`) + **Edit details** button. |
| **8** | **Share, Report & Check Another Footer** | **Always shown.** | **Share this check** (durable 30-day Neon `ShareRecord` link), **Report a concern** (`/report`), and **Check another product**. |

---

## 4. Copy & Language Governance

1. **Prohibited Words & Unsupported Claims in TrueLabel-Authored Copy (`Safeguard E`):** Never write *genuine*, *fake*, *counterfeit* (except verbatim official alert titles), *authentic*, *original*, *real*, *legit*, *safe*, *pure*, *"is OK"*, or *"good to use"* (`src/domain/__tests__/copy-audit.test.ts`). Every consumer claim must map to evaluated evidence: never display mystery confidence percentages, never claim a barcode or registration match proves physical genuineness, and never claim *"no recall exists"* when an alert source was unreachable.
2. **Tone & Case:** Sentence case throughout; calm, factual, non-accusatory wording; zero all-caps shouting (*"NOT"*); zero internal engineering jargon (*"partial statutory dataset"*, *"provenance gate"*, *"heuristic fallback"*).
3. **Bilingual Parity (`en` & `pcm`):** All outcome templates and limitation notices map to translation keys in `src/messages/en.json` and `src/messages/pcm.json`. Pidgin strings remain gated behind `needs-native-review` until signed off by native speakers (`AGENTS.md` §13).

---

## 5. Shareable Report (`/shares/[token]`) & Suspicious Product Reporting (`/report`)

### 5.1 Shareable Verification Report
- Generates a 30-day read-only URL backed by Neon `ShareRecord` (`FR-SHARE-02`).
- Server recomputes the decision deterministically from stored inputs (`confirmedPack` + `officialCheck`), preserving `manufacturer` and `applicant` separately, `expiryFormatPreference`, any active `Safety alert`, the copied-identifier limitation, and `Based on the NAFDAC result you entered on [date]` when applicable.
- Contains **zero** photos, **zero** scratch PINs, and **zero** sender identity.

### 5.2 Reporting Suspicious Products (`/report`)
- Pre-formats a clean plain-text summary of the observed pack details and detected discrepancies that the consumer can copy in one tap.
- Lists **only** human-verified official reporting destinations from `src/data/officialSources.ts` (`lastVerifiedOn` ISO date within 90 days) filtered by category—for example, NAFDAC toll-free `0800-1-623322` and `sf.alert@nafdac.gov.ng` for NAFDAC-regulated goods, and verified FCCPC/SON complaint channels once owner-verified for electronics and general goods.
- Never implies that submitting TrueLabel's internal feedback form lodges a formal statutory case with a regulator.

---

## 6. Visible to Consumers vs. Internal System Logic

| Concern | Visible to the Consumer | Kept Strictly Internal |
|---|---|---|
| **Category & Authority Routing** | Plain category label (*Medicine*, *Food*, *Electronics*) with option to edit if misclassified. | `CategoryVerificationProfile` rules, provider selection predicates, NRN prefix regexes. |
| **Evidence Sources** | Human-readable source attribution (*NAFDAC Greenbook*, *GS1 barcode check*, *Result you entered on 16 Dec 2026*) + checked date. | `EvidenceClassification` enum values, Prisma `sourceId` keys, `sourceCoverage: 'partial'` terminology, Redis cache hit/miss states. |
| **Confidence & Similarity** | Targeted prompt to double-check a blurry field when OCR confidence is low. | Numeric Gemini `confidenceScore` (`0.81`), Levenshtein edit distances, token-overlap ratios. |
| **Unavailable Integrations** | Honest plain statement (*"We could not check NAFDAC's register automatically"*) + 1-minute `OfficialCheckCard` handoff. | `NAFDAC_LIVE_LOOKUP = false` flags, partner API credential states, Upstash circuit-breaker metrics. |
| **PIN & Audit Security** | Clear note that scratch PINs are not saved and SMS checks happen on the user's phone. | `[PROTECTED_PIN]` log scrubbers, `SHA-256` share token hashes, `VerificationAudit` rows. |
