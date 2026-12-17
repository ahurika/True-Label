-- CreateTable
CREATE TABLE "SavedVerification" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "registrationNumber" TEXT,
    "brand" TEXT,
    "productName" TEXT,
    "category" "Category" NOT NULL DEFAULT 'other',
    "verdict" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "confirmedInputs" JSONB NOT NULL,
    "resultPayload" JSONB NOT NULL,
    "sourceCheckedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "SavedVerification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SavedVerification_createdAt_idx" ON "SavedVerification"("createdAt");
CREATE INDEX "SavedVerification_verdict_createdAt_idx" ON "SavedVerification"("verdict", "createdAt");

-- CreateTable
CREATE TABLE "ScanSession" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "consentGranted" BOOLEAN NOT NULL DEFAULT true,
    "state" JSONB NOT NULL,

    CONSTRAINT "ScanSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScanSession_expiresAt_idx" ON "ScanSession"("expiresAt");
CREATE INDEX "ScanSession_status_idx" ON "ScanSession"("status");
