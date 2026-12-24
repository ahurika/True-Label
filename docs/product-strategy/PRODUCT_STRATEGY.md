# TrueLabel Product Strategy

> **Working Tagline:** *Know what you're buying.*  
> **Document Role:** Authoritative Product Vision, Scope, Principles & Boundaries  
> **Cross-References:** [`EVIDENCE_TAXONOMY.md`](./EVIDENCE_TAXONOMY.md) · [`CATEGORY_VERIFICATION_MATRIX.md`](./CATEGORY_VERIFICATION_MATRIX.md) · [`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md)

---

## 1. Product Vision

**[Approved Direction]** TrueLabel is a consumer product trust and authenticity platform built for the Nigerian market.

When a consumer picks up a product in a pharmacy, supermarket, open market, convenience shop, or online delivery parcel, TrueLabel helps them answer five distinct, evidence-grounded questions in seconds:

1. **Regulatory standing:** Is this product properly registered or certified under the Nigerian authority that governs its category (where applicable)?
2. **Product identity:** Do the brand, product name, manufacturer/applicant, ingredients, strength, model, or barcode match a known product record?
3. **Packaging & label consistency:** Is the printed packaging internally consistent and aligned with expected product attributes and shelf-life dates?
4. **Authorised authentication:** Does an authorised manufacturer, brand owner, or item-level authentication mechanism recognise this specific item or code (where available)?
5. **Safety intelligence:** Is this product, brand, or batch associated with an official recall, regulatory safety alert, withdrawal, or credible manufacturer safety notice?

---

## 2. Problem Statement

### 2.1 The Consumer Reality in Nigeria
**[Verified Fact]** Nigerian shoppers routinely buy everyday goods—antimalarials, pediatric syrups, packaged foods, bottled and sachet water, cosmetics, electrical accessories, and household chemicals—across fragmented supply chains where authentic goods, expired stock, grey-market imports, lookalike brands, and falsified packaging coexist.

Consumers face four practical barriers at the point of purchase:
1. **Fragmented regulatory landscape:** Different product categories fall under different Nigerian statutory mandates—**NAFDAC** (food, drugs, water, cosmetics, medical devices, packaged chemicals), **SON** (industrial standards via MANCAP, SONCAP, and Product Authentication Marks [PAM]), **NCC** (telecommunications and radio electronics type approval), and **FCCPC** (cross-sector consumer safety enforcement and recalls). Consumers should never have to know which agency or portal governs a given item.
2. **Copied public identifiers:** Counterfeiters routinely copy real NAFDAC registration numbers, real GTIN barcodes, and real manufacturer addresses onto falsified packs. A tool that merely checks whether a registration number exists—without checking whether the number belongs to *that exact product, strength, and maker*, and without explaining what documentary numbers cannot prove—creates dangerous false confidence.
3. **Opaque verification dead ends:** **[Verified Fact]** Early TrueLabel builds relied on a small local statutory seed list (`prisma/seed.ts` currently contains zero `isProductionEligible: true` rows) and surfaced internal database-coverage jargon (*"partial statutory reference dataset"*). While commit `b4e22e8` mitigated the dead end via `OfficialCheckCard` browser handoff, consumers still need automatic, multi-source checks inside TrueLabel wherever lawful evidence is available.
4. **Inaccessible recall intelligence:** **[Verified Fact]** Official safety alerts (such as NAFDAC's ~403 published recall bulletins on `nafdac.gov.ng`) are published as long-form prose announcements or PDFs rather than consumer-searchable batch tools. Shoppers rarely know whether the specific batch code in their hand is under recall.

### 2.2 Why Single-Source Dependence Fails
**[Approved Direction]** Designing TrueLabel purely as a frontend to NAFDAC portals creates an existential bottleneck:
- **[Verified Fact]** None of NAFDAC's portals (NAPAMS, Greenbook, iRIMS, Recalls) currently offer an open, self-serve public developer API (`docs/research/NAFDAC_INTEGRATION_FEASIBILITY_AUDIT.md` §1).
- Non-NAFDAC categories (such as electronics, electrical cables, phone chargers, and general consumer durables) have no NAFDAC registration number at all.
- Even within NAFDAC-regulated categories, regulatory registration only proves that a *product line* was licensed—only item-level serialization or authorised manufacturer enrolment can authenticate an *individual physical unit*.

TrueLabel therefore shifts from **single-register lookup** to **multi-evidence orchestration**, combining curated/synced regulatory records, GS1/identifier registries, packaging consistency analysis, safety alert intelligence, consumer-assisted official handoffs, and direct manufacturer/distributor enrolment.

---

## 3. Target Users

### 3.1 Primary Segment: Everyday Nigerian Shoppers
- **Context:** Buying groceries, beverages, water, personal care items, electronics accessories, or household goods in supermarkets, neighbourhood stores, open markets, or via social/e-commerce sellers.
- **Core Job:** *"Before I pay or open this pack, tell me quickly if anything on this label conflicts with known records, if it is expired or recalled, or if the maker recognises it—without making me fill long forms."*
- **Constraints:** Mid-range Android smartphones (e.g., Tecno, Infinix, Samsung A-series, Xiaomi), variable lighting, intermittent 3G/4G connectivity, tight data budgets, bilingual fluency across English (`en`) and Nigerian Pidgin (`pcm`).

### 3.2 Primary Caregiver Segment: Family & Household Caregivers
- **Context:** Parents, adult children, and family caregivers buying medicines, infant/children's food, water, and skin/personal care products for vulnerable household members.
- **Core Job:** *"Help me verify that this medicine pack's registration number, active ingredient, and strength match official records, check if its batch is recalled, read printed label directions clearly without altered dosing advice, and share the check receipt with my family."*

### 3.3 Secondary / Future Segment: Retailers, Pharmacists & Procurement Officers (TrueLabel Business Adjacent)
- **Context:** Independent pharmacies, patent medicine vendors, mini-marts, and electronics dealers inspecting wholesale cartons before shelving stock.
- **Note:** Served organically by the free consumer web app initially; bulk batch checking and distributor verification workflows belong to later phases (`BUSINESS_PLATFORM_STRATEGY.md`).

### 3.4 Future Supply-Side Partners: Manufacturers & Authorised Importers/Distributors
- **Context:** Legitimate Nigerian manufacturers (FMCG, pharmaceutical, electrical, personal care) and authorised brand importers seeking to protect their brands by enrolling official product catalogues, expected packaging specs, batch prefixes, and serialized authentication endpoints via **TrueLabel Business** (`BUSINESS_PLATFORM_STRATEGY.md`).

---

## 4. Value Proposition & Strategic Differentiation

**Consumer Promise:** *Know what you're buying—what matches, what conflicts, what is recalled, and what cannot yet be proven.*

| Existing Alternative | What It Does Well | Where It Falls Short for Consumers | TrueLabel Differentiation |
|---|---|---|---|
| **Government Portals (NAPAMS, Greenbook, SON MANCAP, NCC)** | Authoritative statutory source of truth for their specific mandate. | Siloed across agencies; mobile-unfriendly tables; no camera reading; no cross-check against pack strength/expiry/recalls. | Single camera/manual entry point; automatic category routing; multi-field consistency check; guided browser handoff when direct data is unavailable. |
| **SMS Scratch-Code Systems (NAFDAC MAS: Sproxil, mPedigree, etc.)** | Item-level one-time PIN check on participating medicines. | Applies only to enrolled medicines; 5 different shortcodes (`38351`, `38353`, `38120`, `20966`, `1393`); zero coverage of food, water, cosmetics, or non-MAS drugs. | Integrates MAS shortcode guidance and future partner APIs *alongside* regulatory, label, and recall checks in one unified report. |
| **Generic Barcode / QR Scanner Apps** | Fast GTIN/QR decoding. | Reads raw digits or opens unverified web search snippets; treats any valid barcode as "real". | Validates GS1 check digits and company prefixes as *identity evidence only*, cross-checking brand/product claims and warning that barcodes are easily copied. |
| **General-Purpose AI Chatbots (ChatGPT, Gemini consumer chat)** | Flexible visual OCR and conversational summaries. | Hallucinates registration statuses; lacks deterministic provenance gates; can be tricked by prompt-injected labels; gives unsafe medical interpretations. | **Zero-AI Verdict Law**: AI only extracts structured text; 100% deterministic TypeScript engine evaluates provenance-verified evidence. |

---

## 5. Approved Product Scope: Long-Term Categories vs. Narrowed Initial Pilot

**[Approved Direction — `PO-DEC-03` & `PO-DEC-10`]** TrueLabel retains a long-term multi-category architecture across **eight parent consumer product categories** mapped deterministically to **eleven granular category codes** (10 existing in `prisma/schema.prisma` + 1 planned additive `electronics` code for Wave 3, defined canonically with all unresolved sub-category mappings in `CATEGORY_VERIFICATION_MATRIX.md` §1.1), while **strictly restricting the initial pilot** to three categories (`CATEGORY_VERIFICATION_MATRIX.md` §4):

### 5.1 Initial Pilot Scope (`Phase E.1a` — Restricted Scope, Not Comprehensive Market Coverage)
1. **Human Pharmaceutical Medicines** (`medicine`) — Prescription and OTC human pharmaceuticals verified against NAFDAC Greenbook criteria, unit-aware strength comparison, MAS SMS guidance, and recall notices.
2. **Packaged Foods** (`food`) — Pre-packaged dry and shelf-stable retail foods carrying printed NAFDAC registration numbers, manufacturer identity, and expiry/best-before dates.
3. **Bottled and Canned Beverages** (`beverage`) — Factory-sealed bottled, canned, and carton beverages carrying printed NAFDAC registration numbers and expiry/batch markings.

> **Explicit Pilot Exclusions (`PO-DEC-03`):**
> - **Herbal products (`herbal`)**, **Medical devices (`device`)**, and **Sachet water** are **held outside the initial pilot** until their distinct evidence coverage, NRN prefix resolution, and physical packaging OCR reliability are independently assessed and signed off.
> - The initial pilot relies on **150–250 two-person human-audited seed records** (`PO-DEC-07`) plus consumer-initiated official NAFDAC portal handoffs (`OfficialCheckCard`) and **must never be marketed or described as comprehensive coverage of the Nigerian market**.

### 5.2 Long-Term Platform Scope (Post-Pilot Expansion Waves — `PO-DEC-10`)
- **Packaged Water (`water`):** Bottled table water (following dedicated NAPAMS prefix confirmation) and, only after physical LDPE ink-smear OCR validation, sachet water.
- **Herbal Products & Consumer Medical Devices (`herbal`, `device`):** Enabled only after sub-category rules separate herbal listing caveats and device identifiers from single-molecule pharmaceutical strength gates.
- **Beauty & Personal Care (`cosmetic`, `toothpaste`):** Skincare, haircare, soaps, cosmetics, and oral care.
- **Household Products (`household`):** Sub-classified into NAFDAC-regulated chemical biocides/disinfectants/insecticides vs. non-NAFDAC general cleaning/household goods.
- **Electronics & Electrical Products (`electronics` — planned additive category):** Chargers, power banks, cables, sockets, lighting, appliances, and NCC-regulated telecom equipment (where NAFDAC registration is `Not applicable`).
- **Other Packaged Consumer Goods (`other`):** General barcoded or brand-enrolled retail goods evaluated via identity and safety evidence without false statutory registration assumptions.

---

## 6. Ten Non-Negotiable Product Principles

1. **Evidence Over Claims:** Every outcome is strictly bounded by the evidence families actually inspected. No single weak signal (an OCR read, a valid GTIN check digit, or an unverified user report) can produce a `Verified` outcome.
2. **Two Entry Doors Only:** Consumers begin every check through **Scan a product** or **Enter product details manually**. Complexity lives in backend orchestration, never in forcing users to pick databases or agencies.
3. **Independence From Single-Agency Bottlenecks:** TrueLabel delivers immediate value without waiting for private NAFDAC API keys by combining verified local mirrors, GS1/identifier checks, label consistency rules, safety intelligence, manufacturer enrolment, and consumer-initiated official portal handoffs.
4. **Four Distinct Outcomes — Registration != Physical Authenticity (`PO-DEC-01`):** A registration number, barcode, QR code, OCR read, or matching product record alone **never** proves a physical item is genuine. TrueLabel uses **`Verified`** exclusively when authorised item-level authentication passes alongside identity and applicable regulatory gates, uses **`Records match — pack not authenticated`** to deliver clear documentary value with a permanent copied-identifier warning, uses **`Discrepancy detected`** for material conflicts, and reserves **`Unable to verify`** for insufficient, unavailable, stale, or ambiguous evidence.
5. **Safety Alerts Override Positive Hero Messaging — Unavailable Sources Never Invent or Deny Recalls (`PO-DEC-02`):** Safety intelligence is evaluated on an independent plane across three distinct availability states: (a) a **confirmed active matching safety alert** suppresses positive hero badges (`Verified` and `Records match — pack not authenticated`) while preserving underlying `D1–D4` findings in evidence details; (b) a **successfully checked index with no applicable alert** discloses the checked source and freshness date; and (c) an **unavailable or inconclusive safety source** displays an explicit `Safety check unavailable` state without inventing a recall, displaying unsupported `DO NOT USE`, claiming no recall exists, or falsifying underlying `D1–D4` findings.
6. **Zero-AI Verdict & Classification Law (`PO-DEC-05`):** Multimodal AI extracts text and offers low-trust category hints; it **never** selects verdicts and **never** silently decides which regulatory rules apply.
7. **Lawful & Transparent Data Sourcing:** Zero unsanctioned scraping, zero CAPTCHA/WAF circumvention, and zero fabrication of official records. Every evidence item carries explicit source classification and freshness timestamps.
8. **Commercial Firewall:** Future TrueLabel Business partnerships enable brands to supply authoritative product catalogues and serialized authentication endpoints, **never** to suppress regulatory discrepancies, recalls, or competitor records.
9. **Medicine Label-Only Safety:** For medicines, TrueLabel displays verbatim printed directions and active strength checks only—never dosing advice, schedule conversions (`BD`/`TDS`), interaction checks, or clinical guidance, and always includes the mandatory pharmacist notice.
10. **Privacy by Default:** Product photos are processed transiently in memory and discarded immediately (zero image persistence). Consumer checks require no user account or personal identity.

---

## 7. Explicit Product Boundaries (What TrueLabel Is Not)

TrueLabel **does not and must never claim to**:
- Perform chemical, microbiological, or laboratory testing of physical contents.
- Certify that any food, water, medicine, cosmetic, or electrical device is "safe", "pure", or "hazard-free".
- Replace NAFDAC, SON, NCC, FCCPC, a licensed pharmacist, a physician, or an electrical safety inspector.
- Guarantee detection of every counterfeit (high-grade counterfeits or refilled original containers without one-time tamper-evident serialization cannot be detected from exterior print alone).
- Issue medical dosing instructions or diagnostic guidance.

---

## 8. Product Success Measures

**[Architectural Proposal]** Success is measured by **decision clarity, evidence coverage, and consumer trust**, never by inflating positive `Verified` rates:

| Metric Category | Concrete Measure | Classification & Target / Guardrail |
|---|---|---|
| **Time-to-Assessment** | Median end-to-end duration from photo snap / manual submit to rendered outcome. | **[Proposed Engineering Target — Unvalidated on Nigerian 3G/4G]:** `< 4.0s` (scan with OCR), `< 500ms` (manual entry against local/cached Neon + Redis). *Not yet a measured production SLO.* |
| **Dead-End Elimination Rate** | Share of `Unable to verify` checks that provide a concrete, actionable next step (verified official register handoff, category/date confirmation prompt, or MAS SMS instruction). | **[Product Design Target]:** `100%` of `Unable to verify` results distinguish missing/unavailable evidence from negative findings and offer a clear next step. |
| **Zero False Overclaiming (Hard Gate)** | Rate at which documentary-only, brand-only, GTIN-only, QR-only, or OCR-only evidence produces `Verified`, or active recalls display a positive hero badge. | **[Deterministic Code Invariant]:** `0.0%` in automated regression and evaluation suites (`100%` compliance with `PO-DEC-01` & `PO-DEC-02`). |
| **Discrepancy & Recall Precision** | Precision of `Discrepancy detected` and `Safety alert` on evaluation sets (copied numbers, wrong drug strengths, expired licenses, exact recalled batches). | **[Evaluation Target]:** `>= 95%` precision; `0` false discrepancies from unavailable sources, missing optional fields, or `Applicant != Manufacturer`. |
| **Comprehension & Trust** | Moderated Nigerian user testing: % of participants who accurately distinguish `Verified` vs. `Records match — pack not authenticated` vs. `Unable to verify`. | **[Pilot Validation Gate]:** `>= 80%` accurate comprehension across English and Nigerian Pidgin cohorts before broader rollout. |
