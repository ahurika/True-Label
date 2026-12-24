# TrueLabel Business Platform Strategy (Future Capability)

> **Document Role:** Future Supply-Side Brand & Distributor Surface, Enrolment Workflows & Trust-Isolation Boundaries  
> **Sequencing Rule:** Future capability (Phase F) — **never** a prerequisite or reason to delay TrueLabel Consumer (Phases C–E)  
> **Cross-References:** [`PRODUCT_STRATEGY.md`](./PRODUCT_STRATEGY.md) · [`EVIDENCE_TAXONOMY.md`](./EVIDENCE_TAXONOMY.md) · [`VERIFICATION_DECISION_MODEL.md`](./VERIFICATION_DECISION_MODEL.md) · [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md)

---

## 1. Strategic Purpose: Closing Nigeria's Item-Authenticity Gap

**[Approved Direction]** Government regulatory registers (NAFDAC Greenbook, NAPAMS, SON MANCAP, NCC Type Approval) license *product lines*, not individual physical boxes or Production Batches. Moreover, non-NAFDAC categories (such as power banks, phone chargers, electrical cables, cosmetics, and general packaged goods) often lack any public item-verification portal.

**TrueLabel Business** is the future supply-side surface (**Readiness: `5. Planned but not implemented`**) allowing legitimate **Manufacturers (Brand Owners / Nigerian Marketing Authorization Holders)** and **Authorised Distributors / Importers** to enrol authoritative product master records, packaging reference specifications, batch rules, and item-level serial/PIN verification directly into TrueLabel's evidence engine—allowing enrolled serialized units to qualify for **`Verified`** (`PO-DEC-01`) while unserialized enrolled SKUs strengthen **`Records match — pack not authenticated`** and discrepancy detection.

---

## 2. Boundary Between TrueLabel Consumer and TrueLabel Business

| Product Surface | Target Users | Core Capabilities | Relationship to Revenue & Trust |
|---|---|---|---|
| **TrueLabel Consumer**<br>*(Active Priority — Narrowed Initial Pilot & Post-Pilot Waves)* | Everyday Nigerian shoppers, parents, family caregivers, retail buyers. | • Free scan & manual product checks.<br>• Four primary outcomes (`Verified`, `Records match — pack not authenticated`, `Discrepancy detected`, `Unable to verify`) + hero-overriding `Safety alert`s (`PO-DEC-01`, `PO-DEC-02`).<br>• Plain-language evidence & limitation explanations.<br>• Durable 30-day read-only share links & suspicious-product reporting. | **100% free, no account required, commercially neutral.** Works whether or not a brand is a TrueLabel Business customer. |
| **TrueLabel Business**<br>*(Future Phase F Expansion)* | Verified manufacturers, Nigerian MAHs, and authorised sole importers/distributors. | • Organization KYB & brand/GTIN ownership verification.<br>• Official SKU catalogue & packaging checklist enrolment.<br>• Batch/lot format & validity publishing.<br>• Hosted one-time serial/PIN ledger or webhook integration (`ManufacturerVerificationAdapter`).<br>• Voluntary product update & safety withdrawal notices. | Optional B2B participation/SaaS layer. **Zero ability to buy outcomes, alter government records, or hide warnings.** |

---

## 3. Core TrueLabel Business Capabilities (Phase F Scope)

### 3.1 Organization Onboarding & KYB Verification
Before any organization can publish a single byte of `manufacturer_supplied` or `authorised_distributor` evidence, TrueLabel operations must verify and record:
1. **Legal Entity Proof:** Corporate Affairs Commission (`CAC`) registration (for Nigerian entities) or verified foreign manufacturer corporate identity + TIN.
2. **Brand / Identifier Authority Proof (Role-Specific):**
   - *Manufacturer / Brand Owner:* GS1 Global Company Prefix (`GCP`) certificate matching enrolled GTINs, registered trademark certificate, or verified NAFDAC `Applicant` / SON `MANCAP` holder identity.
   - *Authorised Distributor / Importer:* Signed, unexpired Manufacturer Authorization Letter (`MAL`) naming the Nigerian territory, covered brands/SKUs, and validity dates (`validUntil`).
3. **Scoped RBAC Permissions:** Tenant accounts are cryptographically scoped strictly to their verified `brandIds` and `gs1CompanyPrefixes`. An enrolled distributor for *Brand X* cannot submit or edit records for *Brand Y*.

### 3.2 Product Enrolment & Identity Records (`Family B` & `Family C`)
Verified brand accounts can submit structured SKU master data into staging for publication as `manufacturer_supplied` / `authorised_distributor` evidence:
- Official product name, brand, variant, pack sizes, GTIN-13/14, model number, and physical manufacturing sites vs. Nigerian importer/applicant.
- Expected packaging attributes (`ReferenceProduct` checklists: security seal type, tamper-band location, date format convention `DD/MM/YYYY` vs `MM/YY`, rated voltage/wattage for electronics).
- Packaging revision history (so old unexpired stock with v1 artwork and new stock with v2 artwork both validate without false discrepancies!).
- Claimed regulatory identifiers (e.g., NAFDAC NRN, SON MANCAP ID, NCC Type Approval ID)—which remain marked *Brand-declared identifier (pending independent regulatory verification)* until matched against an `official_regulatory` / `official_certification` source!

### 3.3 Item-Level Serial & Batch Authentication (`Family D`)
TrueLabel Business supports two integration modes matching `ManufacturerVerificationAdapter` (`src/domain/providers/manufacturer-verification-provider.ts`):
1. **External Brand Webhook / Partner Gateway:** TrueLabel posts `{ code, gtin, brand, productName }` over mTLS / Bearer-authenticated HTTPS (`assertSafeExternalUrl` allowlisted) to the brand's serialization server (`0-second` cache, `[PROTECTED_PIN]` masking) and receives `{ authenticated, alreadyVerified, firstVerifiedAt }`.
2. **TrueLabel-Hosted Serialized Pack Ledger (For Nigerian SMEs Without Custom Servers):** Participating local manufacturers upload cryptographic hashes (`HMAC-SHA256`) of one-time hidden pack codes or serialized QR tokens tied to a specific enrolled SKU and production batch (`batchNumber`, `manufactureDate`, `expiryDate`), enabling instant item-level `Verified` checks and automatic `already_verified` replay detection on clone attempts.

### 3.4 Product Updates & Voluntary Safety Withdrawal Notices (`Family E`)
- Brands can submit official batch recalls, voluntary quality withdrawals, or counterfeit-batch advisories for their own verified SKUs.
- **Human Co-Sign Safeguard (Deferred Phase F Gate):** Brand-submitted safety notices enter review staging and require **TrueLabel human reviewer co-sign** (`verifiedBy`, `verifiedAt`) before becoming active hero-overriding `Safety alert`s, preventing malformed batch wildcards from alarming unaffected stock.
- Published notices appear explicitly attributed as **`Manufacturer safety notice — issued by [Verified Brand Name]`**, keeping statutory alerts (`NAFDAC`, `FCCPC`, `SON`) distinct from voluntary brand notices.

---

## 4. Non-Negotiable Trust Firewall (Business vs. Independent Evidence)

```mermaid
flowchart LR
    Biz["TrueLabel Business Portal / API (Manufacturer or Authorised Distributor)"]
    Firewall{"Trust-Isolation & Provenance Firewall"}
    Biz --> Firewall

    Firewall -->|"Allowed (Scoped to Verified Brand/GCP)"| Allowed["Writes ONLY to: manufacturer_supplied / authorised_distributor SKU, Serial, & Brand-Recall Records"]
    Firewall -.->|"STRICTLY BLOCKED"| Blocked1["Cannot create, edit, or mark active any official_regulatory / official_certification record"]
    Firewall -.->|"STRICTLY BLOCKED"| Blocked2["Cannot suppress, edit, or dismiss NAFDAC / FCCPC / SON Safety Alerts"]
    Firewall -.->|"STRICTLY BLOCKED"| Blocked3["Cannot alter deterministic decision rules or buy 'Verified' status without Family D item auth"]
    Firewall -.->|"STRICTLY BLOCKED"| Blocked4["Cannot access consumer PII or competitor scan intelligence"]
```

### Five Hard Governance Rules
1. **Regulatory Independence:** A manufacturer submitting `"NAFDAC Reg. No.: A1-9999, Status: Active"` in TrueLabel Business **never** creates an `official_regulatory` record. If `A1-9999` is expired or absent in NAFDAC records, TrueLabel still displays the regulatory gap or discrepancy honestly.
2. **Conflict Transparency:** If `manufacturer_supplied` SKU data conflicts with an `official_regulatory` NAFDAC/SON/NCC record or `gs1_identifier_service` company ownership record, the decision engine surfaces `Discrepancy detected` (`CROSS_SOURCE_CONFLICT`) rather than letting the paying brand override the statutory record.
3. **No Paid Badges (`PO-DEC-01`):** Enrolling a static SKU catalogue in TrueLabel Business strengthens `Family B` (Identity) and `Family C` (Packaging Consistency)—supporting `Records match — pack not authenticated` where regulatory rules are also met—**not** `Family D` (Item Authentication). To unlock `Verified`, the brand must provide verifiable item-level authentication (`Family D`) **and** pass all applicable statutory and safety gates (`VERIFICATION_DECISION_MODEL.md` §3.1).
4. **Immutable Recall & Hero-Override Priority (`PO-DEC-02`):** No commercial account or support ticket can suppress an active `official_regulatory` recall notice or prevent an active recall from suppressing positive `Verified` / `Records match` hero messaging.
5. **Distributor Expiry Enforcement:** When an `authorised_distributor`'s Manufacturer Authorization Letter (`validUntil`) expires—or is revoked by the parent `manufacturer_supplied` brand owner—their distributor authority degrades immediately to inactive without deleting historical audit logs.
