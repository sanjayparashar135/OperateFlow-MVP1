-- Build 9: historical estimation provenance + RequestAssessmentAgent generation state
-- Additive and backward-compatible; preserves existing assessment and business data.

ALTER TABLE "IntakeFlow"
ADD COLUMN IF NOT EXISTS "indicativeEstimationSnapshot" JSONB,
ADD COLUMN IF NOT EXISTS "indicativeEstimationAt" TIMESTAMP(3);

ALTER TABLE "FlowAssessment"
ADD COLUMN IF NOT EXISTS "historicalBaselineSnapshot" JSONB,
ADD COLUMN IF NOT EXISTS "historicalBaselineAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "historicalBaselineSource" TEXT,
ADD COLUMN IF NOT EXISTS "submissionIndicativeSnapshot" JSONB,
ADD COLUMN IF NOT EXISTS "estimationAdjustmentReason" TEXT,
ADD COLUMN IF NOT EXISTS "aiGenerationStatus" TEXT NOT NULL DEFAULT 'NOT_GENERATED',
ADD COLUMN IF NOT EXISTS "aiGenerationStartedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "aiGenerationError" TEXT,
ADD COLUMN IF NOT EXISTS "aiSuggestedSolutionApproach" TEXT,
ADD COLUMN IF NOT EXISTS "aiSuggestedDependencies" TEXT,
ADD COLUMN IF NOT EXISTS "aiSuggestedRisks" TEXT;

CREATE INDEX IF NOT EXISTS "FlowAssessment_aiGenerationStatus_idx"
ON "FlowAssessment"("aiGenerationStatus");
