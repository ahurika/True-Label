# Workstream G — Pilot Data Governance

> **Pilot scope:** human pharmaceutical medicines (`medicine`), packaged foods (`food`), bottled/canned beverages (`beverage`). Sachet water, herbal products, medical devices excluded from initial pilot (`PO-DEC-03`).

## 1. Pilot Data Scope

- 150-250 production-eligible `RegistryRecord` rows total across the three pilot categories.
- Initial active public safety alerts/recalls affecting pilot categories (minimum: enough to exercise NRN match, batch match, product-wide match, withdrawn/superseded non-trigger).
- Sources limited to official NAFDAC-derived evidence (Greenbook/register pages, gazette/public register extracts, official recall notices) curated manually.
- No synthetic fixtures marked production-eligible. No scraped bulk datasets.

## 2. Required Record Fields

### RegistryRecord (minimum for production-eligible)
- Identity: `registrationNumber`, `normalizedRegistrationNumber` (after migration), `category`, `productName`, `brandName`, `manufacturer`.
- Status: `status` (`active|inactive|ongoing_renewal|unknown`), `approvalDate?`, `expiryDate?` (ISO where known).
- Provenance: `sourceId` -> `RegistrySource` with authority/source name/URL/type; `sourceUrl` (specific record/page), `retrievedAt`, `lastVerifiedAt`, `fieldProvenance` map.
- Governance: `evidenceClass='curated_registry'` (or approved class), `isProductionEligible=true`, `verificationNotes`.
- Medicine-specific when available: `dosageForm`, `activeIngredients`, `strengthText/strength`.
- Audit trail: `changeHistory` entry for create/update/review.

### Alert (minimum)
- `alertNumber` (or authority-scoped ID), `authority='NAFDAC'`, `alertStatus='active|withdrawn|resolved|superseded'`.
- `brandName`, `productName`, `registrationNumber?`, `batchNumber?`, `affectedBatches[]?`, `isProductWideRecall`.
- `sourceUrl`, `publishedAt?`, `checkedAt`, `lastVerifiedAt`, `retrievedBy`, `fieldProvenance`, `evidenceClass`, `isProductionEligible`.
- Reason/title/summary and affected-pack evidence used for matching.

## 3. Two-Person Review (Curator != Verifier)

For every production-eligible record:
1. **Curator** collects source evidence (URL/screenshot/PDF reference), enters normalized fields, sets `retrievedAt`, drafts provenance.
2. **Independent verifier** (different person, `verifierId != curatorId`) re-opens source, confirms NRN/brand/product/manufacturer/status/date/category, and signs off.
3. Record is marked production-eligible only after verifier sign-off.
4. Any later edit resets verification state (requires re-verification before production use).

Required metadata: `curatorId`, `verifierId`, `curatedAt`, `verifiedAt`, `verificationNotes`, source evidence reference.

## 4. Update / Expiry / Supersession Process

- **Registry freshness:** re-verify active pilot records every 90 days or sooner on source change; stale records (`lastVerifiedAt` > 90 days) are excluded from positive outcomes.
- **Alert freshness:** review active alerts at least every 14 days; stale index blocks "no matching alert" positive safety claim.
- **Status change:** if source shows expired/inactive/suspended/renewal pending, update status and add `changeHistory` entry; never silently keep `active`.
- **Supersession:** withdrawn/resolved alerts remain stored with status and dates; matching engine ignores non-active alerts.
- **Corrections:** append changeHistory (who/when/what/why/source URL), do not overwrite history.

## 5. Batch / Identifier Rules

- NRN is the primary documentary key; store raw and normalized forms.
- Batch numbers compared case-insensitively after trim/normalization; no fuzzy/substring batch match.
- Product-wide recall must be explicitly marked `isProductWideRecall=true`; batch-specific recall must include affected batch identifiers.
- If a recall is batch-specific and consumer batch is missing, follow `PO-DEC-06` (default recommendation: show active safety warning with "batch not confirmed" and avoid false "no alert").
- GTIN/barcode/serial are structural/item identifiers only; invalid GTIN check digit is a discrepancy signal, not a registry match.

## 6. Duplicate / Conflict Handling

- Duplicate NRN candidates in same category: keep all provenance; block positive auto-selection unless deterministic disambiguation rule passes (exact identity match). Otherwise `Unable to verify` (`inconclusive_result`).
- Cross-source conflict (status, manufacturer, product identity, strength): mark conflict, quarantine record from positive use until resolved by verifier.
- Same alert from multiple captures: dedupe by authority+alertNumber (post TD-04 audit) preserving source evidence.
- No silent overwrite of conflicting values.

## 7. Pilot Exclusions

- No sachet/bulk water, herbal medicines, medical devices, cosmetics/toothpaste, household chemicals, electronics, or "other" as positive pilot categories.
- No MAS/serialization live claims, no GS1 resolver claims, no manufacturer-authenticated "Verified" claims.
- No live NAFDAC portal lookup results shown as authoritative pilot decisions.
- No synthetic fixtures in consumer/reference production paths.

## 8. Audit Trail

Every curated row/change stores:
- source URL(s), evidence class, retrieval/check timestamps.
- curator and verifier identities.
- field-level provenance map for key fields (NRN, brand, product, manufacturer, status, dates).
- changeHistory: timestamp, actor, action, before/after summary, reason.

## 9. Approval / Sign-Off Checklist

- [ ] Curated dataset passes schema/provenance validation script in production mode.
- [ ] `isProductionEligible=true` rows have `curatorId != verifierId`.
- [ ] No synthetic fixture has `isProductionEligible=true`.
- [ ] Category coverage meets pilot minimum counts (med/food/beverage).
- [ ] Active alert set reviewed within 14 days.
- [ ] Spot-check sample (>=10%) independently re-verified.
- [ ] Duplicate/conflict report is zero unresolved for pilot records.
- [ ] Product Owner signs off pilot dataset scope and exclusions.
