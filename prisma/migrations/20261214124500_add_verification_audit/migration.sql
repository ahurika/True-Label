-- Additive, non-destructive migration for backend website-based verification audit trail.
-- Stores non-PII, non-credential verification evidence and source provenance.

CREATE TABLE IF NOT EXISTS "VerificationAudit" (
    "id" TEXT NOT NULL,
    "scanId" TEXT,
    "productIdentifiers" JSONB NOT NULL,
    "extractedAttributes" JSONB NOT NULL,
    "sourcesConsulted" JSONB NOT NULL,
    "sourceResponseStatus" TEXT NOT NULL,
    "matchingEvidence" JSONB,
    "mismatchDetails" JSONB,
    "registrationStatus" TEXT NOT NULL,
    "authenticityStatus" TEXT NOT NULL,
    "overallState" TEXT NOT NULL,
    "cacheStatus" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VerificationAudit_scanId_idx" ON "VerificationAudit"("scanId");
CREATE INDEX IF NOT EXISTS "VerificationAudit_registrationStatus_verifiedAt_idx" ON "VerificationAudit"("registrationStatus", "verifiedAt");
CREATE INDEX IF NOT EXISTS "VerificationAudit_verifiedAt_idx" ON "VerificationAudit"("verifiedAt");
