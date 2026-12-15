-- Additive, non-destructive enum extension for user-driven official NAFDAC register check telemetry.
-- Records zero free text and zero product text.

ALTER TYPE "EventType" ADD VALUE IF NOT EXISTS 'official_check_opened';
ALTER TYPE "EventType" ADD VALUE IF NOT EXISTS 'official_result_entered';
