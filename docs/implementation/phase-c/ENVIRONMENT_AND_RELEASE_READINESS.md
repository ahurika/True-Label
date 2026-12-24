# Workstream K — Environment & Release Readiness

> **Scope:** Environment variables, Preview/Production separation, database and cache safeguards, provider configuration, deployment gates, rollback, monitoring, and operational checks. **No changes to `.env*`, Vercel, or Neon in this document.**  
> **Cross-References:** [`.env.example`](../../../.env.example), [`docs/ENVIRONMENT.md`](../../ENVIRONMENT.md), [`docs/VERCEL_DEPLOYMENT.md`](../../VERCEL_DEPLOYMENT.md), [`docs/SERVER_SETUP_CHECKLIST.md`](../../SERVER_SETUP_CHECKLIST.md), [`deploy-and-observe` skill](../../../.agents/skills/deploy-and-observe/SKILL.md), [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md).

---

## 1. Environment Separation (Required)

| Environment | Vercel | Database | Purpose | Forbidden actions |
|---|---|---|---|---|
| Local development | N/A (dev server) | Local Postgres or Neon **dev branch only** | Developer work, tests | Never point to Production Neon URL |
| Preview | Vercel Preview deployments (from PR/branches per policy) | Neon **branch** dedicated to preview (or shared non-prod) | Integration testing, migration dry-runs | No Production data writes from unreviewed experiments |
| Production | Vercel Production | Neon **primary** (pooled app URL + `DIRECT_URL` for migrations only) | Live users | No `prisma migrate dev`, no ad hoc destructive scripts |

**Rule:** Production secrets and Production `DATABASE_URL`/`DIRECT_URL` must exist only in Vercel Production environment (and secure secret stores), never committed to git.

---

## 2. Environment Variables (Inventory & Handling)

### 2.1 Core application
| Variable | Required (runtime) | Notes |
|---|---|---|
| `NODE_ENV` | Yes (set by platform) | `production` enables strict guards (e.g. MAS `TEST-*` rejected). |
| `NEXT_PUBLIC_SITE_URL` | Yes for correct canonical/share URLs | Must be HTTPS in Production. Align `playwright.config.ts` if it still reads `NEXT_PUBLIC_APP_URL` (tracked gap). |
| `NEXT_PUBLIC_APP_URL` | Optional legacy | Avoid dual usage; prefer `NEXT_PUBLIC_SITE_URL` consistently. |

### 2.2 Database (Neon)
| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Yes (runtime) | Pooled connection string for app/serverless. Never use direct URL as pooled app URL in normal runtime. |
| `DIRECT_URL` | Yes for migrations | Direct connection for `prisma migrate deploy` / `db push` workflows in CI or controlled scripts. **Do not** expose to client bundles (server-only). |

### 2.3 Cache & rate limiting (Upstash Redis)
| Variable | Required when Redis features enabled | Notes |
|---|---|---|
| `UPSTASH_REDIS_REST_URL` | Recommended in Production/Preview | Enables shared rate limits and planned scan/share state when implemented. |
| `UPSTASH_REDIS_REST_TOKEN` | Recommended in Production/Preview | Pair with URL. |

If unset, behavior must match documented fallbacks (e.g. in-memory rate limits only in non-distributed contexts) — **do not** claim production-grade rate limiting without Redis in multi-instance deployments.

### 2.4 AI / OCR
| Variable | Required | Notes |
|---|---|---|
| `GOOGLE_API_KEY` or `GEMINI_API_KEY` | Yes for OCR in normal operation | Server-only. |
| `DAILY_AI_SPEND_CAP_USD` | Recommended | Default `5.00` per `.env.example`; enforce circuit breaker when implemented (`GAP-P2-03`). |
| Spend alert/notification config | Optional | Out of scope for code in this plan unless added; document manual monitoring if absent. |

### 2.5 Security & privacy
| Variable | Required | Notes |
|---|---|---|
| `PSEUDONYMOUS_HASH_SECRET` | **Required in Production** | Used for `POST /api/events` hashing; if missing, current code may fall back to a hardcoded salt (unsafe) — treat as release blocker to enforce presence. |
| `CRON_SECRET` | Required when cleanup cron exists | Bearer token for `GET /api/cron/cleanup`; minimum length per project policy (e.g. 32+ chars). |

### 2.6 External / optional integrations
| Variable | Required | Notes |
|---|---|---|
| `NAFDAC_LIVE_LOOKUP` | Must be `false` for pilot unless explicitly approved | `DR-001`; even if set, code paths may be disabled — **release gate:** verify effective behavior, not only env string. |
| `GS1_DIGITAL_LINK_RESOLVER_URL` | Optional | Future; keep empty unless implemented and tested. |
| Manufacturer API vars (`MANUFACTURER_VERIFICATION_API_URL`, etc.) | Optional | Only when a partner contract exists and tested. |

### 2.7 WhatsApp / Twilio (if enabled)
Variables listed in `.env.example` (`TWILIO_ACCOUNT_SID`, etc.) are out of scope for the web consumer pilot unless explicitly in release scope; document whether enabled in Production.

---

## 3. Startup & Validation Checks (Recommended)

- **Fail fast (Production):** application should refuse to start or should log and disable features clearly if `DATABASE_URL`, `PSEUDONYMOUS_HASH_SECRET`, or required AI keys are missing for features the deployment expects to serve. Document expected behavior per route (e.g. `/api/events` may be restricted without secret).
- **No client exposure:** never expose `DATABASE_URL`, `DIRECT_URL`, `GOOGLE_API_KEY`, `CRON_SECRET`, Redis tokens to `NEXT_PUBLIC_*` variables.
- **Health-style checks (manual or script):** verify `GET /api/health` (if present) and database connectivity in Preview after deploy; add automated check if product requires it.

---

## 4. Database Safeguards

- Use **Neon pooled** URL for the app; **direct** URL only for migrations in controlled environments.
- **Preview:** migrate against a Neon branch; never run `prisma migrate deploy` against Production from a Preview job without explicit approval.
- **Production migration order** (from [`DATABASE_MIGRATION_PLAN.md`](./DATABASE_MIGRATION_PLAN.md)): backup/restore point → `prisma migrate deploy` → deploy app → post-migration verification queries.
- **Backups:** rely on Neon’s backup/PITR capabilities per plan; confirm retention settings align with `POL-01` discussion (audit/log retention separate from DB backups).
- **Prohibited:** `prisma migrate reset`, dropping tables, or running seed that marks synthetic data production-eligible in Production.

---

## 5. Redis Safeguards

- Provision Upstash projects per environment (or strict key prefixes) to avoid Preview/Production key collision.
- Set sensible TTLs for scan state (30 minutes) and rate-limit windows; document keys in implementation.
- Monitor Redis errors: application must degrade per documented policy (e.g. fail closed for OCR rate limits in Production when Redis required).

---

## 6. Provider Configuration Gates

| Provider | Gate before enabling beyond current pilot behavior |
|---|---|
| Gemini Vision | API key set, spend cap configured, rate limits enforced, `ExtractionLog` policy defined. |
| NAFDAC live (Greenbook/iRIMS) | `DR-001` override requires written approval + `NAFDAC_LIVE_LOOKUP` change + legal/ToS review + circuit breakers + tests. **Default remains `false`.** |
| GS1 resolver | Contract/URL allowlist, privacy review, no raw serial logging, tests for timeouts. |
| Manufacturer auth API | Partner agreement, `allowedHosts`, negative-only semantics validated, no PII in logs. |

---

## 7. Deployment Gates (Pre-Release Checklist)

1. **Code quality:** `npm run lint`, `npm run build`, `npm run test`, `npm run test:prod` pass on the release commit (per [`TESTING_AND_ACCEPTANCE_PLAN.md`](./TESTING_AND_ACCEPTANCE_PLAN.md)).
2. **E2E:** `npm run test:e2e` passes against Preview deployment for critical flows (after config fix if needed).
3. **Secrets:** All required env vars set in Vercel Production; no secrets in repo or client bundles.
4. **Flags:** `NAFDAC_LIVE_LOOKUP=false` (unless approved exception with sign-off).
5. **Migrations:** Applied to Production DB via approved process (`DIRECT_URL` from secure runner context), verified.
6. **Smoke test (manual):** Home loads, `/scan/capture` opens, `/review/enter` submits to mocked or real verify path as appropriate, `/result` renders, `/report` shows verified links only.
7. **Observability:** Error tracking (if Sentry enabled) receives test event in Preview; logs show no raw image/base64/OCR text.

---

## 8. Rollback Strategy

- **Application:** Revert to previous Vercel deployment (instant rollback in Vercel). Prefer this over code hotfixes during incidents unless low-risk.
- **Database:** If Migration 1 (additive) caused issues, rollback application code first (reads/writes tolerate missing new columns only if code is designed for fallback). If Migration 2 (destructive) was run prematurely, restore from Neon backup/PITR (accept data loss window per backup policy) — **avoid Migration 2 until after extended stability window.**
- **Feature flags:** If introduced (e.g. Redis scan store), disable flag to fall back to previous behavior where supported.
- **Cron:** Disable cron schedule in Vercel if cleanup job is dangerous; run manual cleanup script only with approval and backups.

**Incident communication:** Follow product/support guidance; do not expose internal stack traces to users.

---

## 9. Monitoring & Operational Checks

### 9.1 What to monitor (minimum)
- Vercel function errors and timeouts (especially `/api/verify`, `/api/scans`).
- Neon connection errors / pool exhaustion symptoms.
- Upstash Redis errors and rate-limit hit rates (once implemented).
- Gemini API errors and spend (manual dashboard check until automated alerts exist).
- Sentry (if enabled) for unhandled exceptions with PII redaction confirmed.

### 9.2 Log hygiene (must follow)
- No request bodies, base64 payloads, OCR extracted text, or `Authorization`/cookie headers in logs.
- Use structured logs with sanitized `diagnosticCode` / error codes as per domain patterns.

### 9.3 Periodic checks (suggested cadence)
- Weekly (pilot): review error rates, share/report link health spot-check, `officialSources.ts` URL validity (manual browser check for critical links).
- After every Production deploy: smoke test checklist above.

---

## 10. Release Artifacts (Documentation)

For each Production release, record (in release notes or internal log):
- Git commit SHA / tag.
- Prisma migration versions applied.
- Env var changes (names only, not values) requiring operator action.
- Known limitations (e.g. `pcm` not enabled, evaluation harness absent).

**End of document.**