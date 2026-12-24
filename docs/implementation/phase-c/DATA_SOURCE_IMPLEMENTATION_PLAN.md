# Workstream F — Data Source Implementation Plan

> **Rule:** No live NAFDAC lookup in initial implementation (`DR-001`, `NAFDAC_LIVE_LOOKUP=false`). Consumer-facing claims must be bounded by source readiness and provenance.

## 1. Source Inventory

| Source family | Authority | Current repo state | Role in pilot |
|---|---|---|---|
| Curated Neon `RegistryRecord` (seeded from official evidence) | NAFDAC-derived curated | Implemented (`RegistrySource/RegistryRecord`, `StatutoryRegistryProvider`) | Primary D1 source for pilot |
| NAFDAC Greenbook (drug/products) | NAFDAC | Provider exists but live disabled by default | Future live lookup only after permission/ToS/reliability gate |
| NAFDAC NAPAMS / other registers | NAFDAC | Source records + URLs present; no live adapter | Metadata/provenance only in pilot |
| NAFDAC iRIMS | NAFDAC | Placeholder provider, disabled | Not pilot |
| NAFDAC public alerts/recalls | NAFDAC | DB + curated fixture fallback in code; fixtures synthetic | Primary D5 source after curated alert ingestion |
| GS1 syntax/DataMatrix | GS1 standards | Local parse/check-digit implemented | Family C structural checks in pilot |
| GS1 resolver / licensed verification | GS1/licensed resolver | Not configured | Future, permissioned |
| Manufacturer/item auth API | Brand owner | Generic adapter scaffold exists | Future D4 only by agreement |
| SONCAP / NCC / third-party DBs | SON/NCC/others | Not implemented | Post-pilot research only (`POL-02`) |

## 2. Source Priority (Pilot)

1. **Curated NAFDAC-derived RegistryRecord/RegistrySource in Neon** (authorized/provenance-verified rows only) — D1.
2. **Curated NAFDAC public safety alerts in Neon** (provenance-validated) — D5.
3. **GS1 local syntax/check-digit/parse** (no external call) — C integrity signal.
4. **User-provided pack evidence** (confirmed NRN, brand, dates) — comparison input, not authority.
5. **Live Greenbook/iRIMS/MAS/GS1 resolver/manufacturer APIs** — disabled/not used in pilot.

## 3. Readiness Levels

| Level | Meaning | Allowed consumer effect |
|---|---|---|
| R0 Research only | URL/authority identified, no integration rights/contract | No runtime use; docs only |
| R1 Metadata ready | Source in `officialSources.ts`/DB metadata, manually verified URL | Show as official link/reference only |
| R2 Curated production dataset | Human-curated records with full provenance, two-person review, production-eligible | Can support D1/D5 claims within scope/freshness |
| R3 Live read integration (guarded) | Feature-flagged adapter, timeout/circuit breaker, ToS/permission confirmed | Can support advisory/lookup evidence; not default |
| R4 Authorized transactional/item-level | Contracted API/authentication provider | Can support D4 Verified when valid |

Current readiness (pilot): curated registry R2 target / R1 actual until seeded; alerts R2 target / R1 actual; Greenbook live R1-R3 blocked by DR-001; iRIMS R0-R1; GS1 local syntax R2-equivalent local; GS1 resolver R0; manufacturer auth R0.

## 4. Greenbook Plan

- **Pilot:** do not scrape/bulk ingest. Use `officialSources.ts` for official link-out and manual curation source only.
- **Curation path:** curator captures evidence from Greenbook page/PDF/gazette entry -> normalized record + provenance -> verifier confirms -> seed/import as `RegistryRecord`.
- **Future live path (post-permission):** keep `NafdacGreenbookProvider` behind `NAFDAC_LIVE_LOOKUP` + explicit env allowlist + circuit breaker + strict timeout; cache normalized evidence, not raw HTML; store retrieval metadata.
- **Guardrail:** Greenbook absence on partial/unreliable lookup cannot produce Discrepancy; live lookup failure => unavailable.

## 5. MAS / Authentication Plan (Future, Permissioned)

- Treat NAFDAC MAS / manufacturer serialization as Family D.
- Prerequisites: written integration agreement, API contract, auth model, replay/clone semantics, rate limits, data-retention terms, sandbox + production credentials.
- Pilot behavior: no MAS integration; UI must not imply scratch-code verification exists.
- When integrated: valid response maps to D4 `valid_item_authentication`; already-used/invalid/replayed maps to `negative_match`; service down maps to unavailable (not pass).

## 6. Future GS1 / SON / NCC Adapters

- **GS1 (next after pilot as available):** keep local GTIN/GS1 parse as baseline; add resolver adapter behind config (`GS1_DIGITAL_LINK_RESOLVER_URL` already scaffolded) with allowlisted host, no raw serial in logs, cache by GTIN+non-sensitive fields.
- **SON:** research-only until `POL-02` confirms permitted digital verification path for SONCAP/e-Product Registration/CAC overlap. No runtime adapter in pilot.
- **NCC:** research-only; type-approval evidence only, never authenticity/safety.
- **All future adapters:** implement `IUnifiedEvidenceProvider`, return `NormalizedEvidenceItem[]`, declare freshness/applicability, include tests for timeout/malformed/negative-match.

## 7. Record Normalization

Normalization rules before storage/compare:
- NRN: uppercase, trim, collapse spaces, normalize hyphen/en-dash variants; store both raw and `normalizedRegistrationNumber`.
- Text identity: Unicode normalize, lowercase compare key, collapse punctuation/whitespace, strip legal suffix noise (`limited`, `ltd`, `plc`, `inc`) for matching only.
- Dates: store ISO dates where explicit; keep raw display string in provenance when needed.
- Strength/ingredients: structured fields for medicine (`strengthText`, parsed value/unit, active ingredients list) where available.
- Barcodes: store GTIN and parsed AI elements separately; never log raw serial in external telemetry.
- Category mapping: explicit profile map (`medicine` NRN forms, `food` NAFDAC Reg No, `beverage` packaged/bottled-canned only; sachet water excluded).

## 8. Caching / Freshness

| Source/evidence | Freshness target | Cache/TTL | Stale behavior |
|---|---|---|---|
| Curated RegistryRecord | 90 days (`lastVerifiedAt`) | DB of record; optional in-memory/Redis read cache 5-15 min | Cannot support positive Verified/Records-match |
| Curated Alert index/result | 14 days (`checkedAt`/index freshness) | DB of record; query-time freshness evaluation | Show `Safety check unavailable` / stale warning; do not claim no alert |
| Live Greenbook/iRIMS (future) | per-response `checkedAt`; recheck policy TBD | Redis short TTL (5-30 min) + circuit breaker | Timeout => unavailable evidence |
| GS1 local syntax | deterministic | none | n/a |
| GS1 resolver/manufacturer (future) | response-time + provider policy | no cache for serial auth unless provider allows; short TTL for non-serial product metadata | Unavailable/negative handled explicitly |

## 9. Failure Handling

- Timeout/error from any adapter => `NormalizedEvidenceItem(status=unavailable|inconclusive)` with reason; orchestrator continues other adapters.
- DB alert lookup failure => D5 `safety_source_unavailable` (P0 fix), not `no_alert`.
- Partial source coverage miss => `Unable to verify` (never absence-based discrepancy).
- Circuit breaker open (future live sources) => unavailable evidence + metric + operator alert.
- Invalid payload/schema from source => inconclusive/unavailable; log sanitized error code.
- Never fabricate source freshness dates; if unknown, mark unknown/stale and suppress positive claim.

## 10. Compliance Notes

- `DR-001`: keep `NAFDAC_LIVE_LOOKUP=false` in all environments until explicit permission/governance approval.
- No automated scraping/bulk harvesting of NAFDAC portals without written authorization.
- No unverified regulator hotlines/URLs in UI; use verified `officialSources.ts` entries only.
- Pilot claims limited to curated production-eligible records and explicit safety availability state.
- PII/secrets: no raw OCR, no images, no raw phone numbers, no raw serials in logs.
- All consumer outcomes must include copied-identifier caveat where applicable and must not claim physical authenticity without D4.
