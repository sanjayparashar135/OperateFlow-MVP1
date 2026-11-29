-- Build 7: AI Administration, Evaluation & Continuous Improvement
-- Forward-only; preserves existing business data.

CREATE TYPE "AiExecutionType" AS ENUM ('BUSINESS', 'EVALUATION', 'DEBUG_REPLAY', 'CANDIDATE_TEST');
CREATE TYPE "PromptLifecycleStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
CREATE TYPE "EvaluationRunStatus" AS ENUM ('PENDING', 'RUNNING', 'PASSED', 'FAILED', 'EXECUTION_ERROR', 'CANCELLED');
CREATE TYPE "EvaluationScenarioResultStatus" AS ENUM ('PENDING', 'RUNNING', 'PASSED', 'FAILED', 'EXECUTION_ERROR', 'CANCELLED', 'SKIPPED');
CREATE TYPE "AiFeedbackStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'IMPROVEMENT_PROPOSED', 'EVALUATING', 'RESOLVED', 'DEFERRED');
CREATE TYPE "AiFeedbackSource" AS ENUM ('TRACE', 'DEBUGGER', 'EVALUATION', 'CONVERSATION_TURN', 'BUSINESS_USER', 'MANUAL');

ALTER TABLE "IntakeRequest" ADD COLUMN "isEvaluation" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "IntakeRequest_isEvaluation_status_idx" ON "IntakeRequest"("isEvaluation", "status");

ALTER TABLE "AiTrace" ADD COLUMN "conversationId" TEXT;
ALTER TABLE "AiTrace" ADD COLUMN "executionType" "AiExecutionType" NOT NULL DEFAULT 'BUSINESS';
ALTER TABLE "AiTrace" ADD COLUMN "agentName" TEXT;
ALTER TABLE "AiTrace" ADD COLUMN "promptVersion" TEXT;
ALTER TABLE "AiTrace" ADD COLUMN "modelConfigVersion" TEXT;
ALTER TABLE "AiTrace" ADD COLUMN "templateVersion" INTEGER;
ALTER TABLE "AiTrace" ADD COLUMN "timeToFirstVisibleMs" INTEGER;
ALTER TABLE "AiTrace" ADD COLUMN "evaluationRunId" TEXT;

CREATE INDEX "AiTrace_executionType_startedAt_idx" ON "AiTrace"("executionType", "startedAt");
CREATE INDEX "AiTrace_evaluationRunId_idx" ON "AiTrace"("evaluationRunId");
CREATE INDEX "AiTrace_promptVersion_startedAt_idx" ON "AiTrace"("promptVersion", "startedAt");
CREATE INDEX "AiTrace_modelConfigVersion_startedAt_idx" ON "AiTrace"("modelConfigVersion", "startedAt");

ALTER TABLE "AiSpan" ADD COLUMN "modelConfigVersion" TEXT;

CREATE TABLE "AiPromptVersion" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "contentParts" JSONB,
    "description" TEXT NOT NULL DEFAULT '',
    "changeRationale" TEXT NOT NULL DEFAULT '',
    "status" "PromptLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    CONSTRAINT "AiPromptVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiPromptVersion_agentId_version_key" ON "AiPromptVersion"("agentId", "version");
CREATE INDEX "AiPromptVersion_agentId_status_idx" ON "AiPromptVersion"("agentId", "status");
CREATE INDEX "AiPromptVersion_status_publishedAt_idx" ON "AiPromptVersion"("status", "publishedAt");

CREATE TABLE "AiModelConfigVersion" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "reasoningEffort" TEXT NOT NULL,
    "maxOutputTokens" INTEGER NOT NULL,
    "otherSettings" JSONB,
    "pricingSnapshot" JSONB,
    "description" TEXT NOT NULL DEFAULT '',
    "changeRationale" TEXT NOT NULL DEFAULT '',
    "status" "PromptLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    CONSTRAINT "AiModelConfigVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiModelConfigVersion_agentId_version_key" ON "AiModelConfigVersion"("agentId", "version");
CREATE INDEX "AiModelConfigVersion_agentId_status_idx" ON "AiModelConfigVersion"("agentId", "status");
CREATE INDEX "AiModelConfigVersion_status_publishedAt_idx" ON "AiModelConfigVersion"("status", "publishedAt");

CREATE TABLE "AiSystemSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,
    CONSTRAINT "AiSystemSetting_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "EvaluationScenario" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "agentOrWorkflow" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "evaluationType" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isHeldOut" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EvaluationScenario_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EvaluationScenario_key_key" ON "EvaluationScenario"("key");
CREATE INDEX "EvaluationScenario_agentOrWorkflow_enabled_idx" ON "EvaluationScenario"("agentOrWorkflow", "enabled");
CREATE INDEX "EvaluationScenario_category_idx" ON "EvaluationScenario"("category");
CREATE INDEX "EvaluationScenario_isHeldOut_enabled_idx" ON "EvaluationScenario"("isHeldOut", "enabled");

CREATE TABLE "EvaluationRun" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "EvaluationRunStatus" NOT NULL DEFAULT 'PENDING',
    "runKind" TEXT NOT NULL DEFAULT 'suite',
    "comparisonMode" BOOLEAN NOT NULL DEFAULT false,
    "baselinePromptVersionId" TEXT,
    "candidatePromptVersionId" TEXT,
    "baselineConfigVersionId" TEXT,
    "candidateConfigVersionId" TEXT,
    "templateVersion" INTEGER,
    "scenarioFilter" JSONB,
    "parameters" JSONB,
    "summaryMetrics" JSONB,
    "estimatedCostCad" DOUBLE PRECISION,
    "costBudgetCad" DOUBLE PRECISION,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "gateResult" JSONB,
    "overrideReason" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    CONSTRAINT "EvaluationRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EvaluationRun_status_createdAt_idx" ON "EvaluationRun"("status", "createdAt");
CREATE INDEX "EvaluationRun_createdById_createdAt_idx" ON "EvaluationRun"("createdById", "createdAt");

CREATE TABLE "EvaluationScenarioResult" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "scenarioVersion" INTEGER NOT NULL,
    "scenarioSnapshot" JSONB NOT NULL,
    "arm" TEXT NOT NULL DEFAULT 'baseline',
    "status" "EvaluationScenarioResultStatus" NOT NULL DEFAULT 'PENDING',
    "turnResults" JSONB,
    "metrics" JSONB,
    "expected" JSONB,
    "actual" JSONB,
    "failedAssertions" JSONB,
    "transcript" JSONB,
    "traceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "latencyMs" INTEGER,
    "estimatedCostCad" DOUBLE PRECISION,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EvaluationScenarioResult_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EvaluationScenarioResult_runId_status_idx" ON "EvaluationScenarioResult"("runId", "status");
CREATE INDEX "EvaluationScenarioResult_scenarioId_createdAt_idx" ON "EvaluationScenarioResult"("scenarioId", "createdAt");
CREATE INDEX "EvaluationScenarioResult_arm_status_idx" ON "EvaluationScenarioResult"("arm", "status");

CREATE TABLE "AiDebugCapture" (
    "id" TEXT NOT NULL,
    "spanId" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "requestPayload" JSONB,
    "responsePayload" JSONB,
    "validationSummary" JSONB,
    "persistenceSummary" JSONB,
    "redactionApplied" BOOLEAN NOT NULL DEFAULT true,
    "captureUnavailable" BOOLEAN NOT NULL DEFAULT false,
    "unavailableReason" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    CONSTRAINT "AiDebugCapture_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiDebugCapture_spanId_key" ON "AiDebugCapture"("spanId");
CREATE INDEX "AiDebugCapture_traceId_capturedAt_idx" ON "AiDebugCapture"("traceId", "capturedAt");
CREATE INDEX "AiDebugCapture_expiresAt_idx" ON "AiDebugCapture"("expiresAt");

CREATE TABLE "AiFeedbackItem" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'medium',
    "agentOrWorkflow" TEXT,
    "source" "AiFeedbackSource" NOT NULL DEFAULT 'MANUAL',
    "status" "AiFeedbackStatus" NOT NULL DEFAULT 'OPEN',
    "rootCauseClass" TEXT,
    "observedBehavior" TEXT NOT NULL DEFAULT '',
    "expectedBehavior" TEXT NOT NULL DEFAULT '',
    "proposedImprovement" TEXT NOT NULL DEFAULT '',
    "resolutionNotes" TEXT NOT NULL DEFAULT '',
    "businessRating" TEXT,
    "businessComment" TEXT,
    "traceId" TEXT,
    "conversationId" TEXT,
    "messageId" TEXT,
    "evaluationScenarioId" TEXT,
    "evaluationScenarioResultId" TEXT,
    "evaluationRunId" TEXT,
    "promptVersionId" TEXT,
    "modelConfigVersionId" TEXT,
    "createdById" TEXT,
    "businessUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "AiFeedbackItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiFeedbackItem_status_createdAt_idx" ON "AiFeedbackItem"("status", "createdAt");
CREATE INDEX "AiFeedbackItem_category_status_idx" ON "AiFeedbackItem"("category", "status");
CREATE INDEX "AiFeedbackItem_source_createdAt_idx" ON "AiFeedbackItem"("source", "createdAt");
CREATE INDEX "AiFeedbackItem_traceId_idx" ON "AiFeedbackItem"("traceId");
CREATE INDEX "AiFeedbackItem_messageId_idx" ON "AiFeedbackItem"("messageId");

CREATE TABLE "AdminAuditEvent" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdminAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminAuditEvent_actorId_createdAt_idx" ON "AdminAuditEvent"("actorId", "createdAt");
CREATE INDEX "AdminAuditEvent_action_createdAt_idx" ON "AdminAuditEvent"("action", "createdAt");
CREATE INDEX "AdminAuditEvent_targetType_targetId_idx" ON "AdminAuditEvent"("targetType", "targetId");

-- Foreign keys (created after all tables exist)
ALTER TABLE "AiPromptVersion" ADD CONSTRAINT "AiPromptVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiPromptVersion" ADD CONSTRAINT "AiPromptVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AiModelConfigVersion" ADD CONSTRAINT "AiModelConfigVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiModelConfigVersion" ADD CONSTRAINT "AiModelConfigVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AiSystemSetting" ADD CONSTRAINT "AiSystemSetting_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_baselinePromptVersionId_fkey" FOREIGN KEY ("baselinePromptVersionId") REFERENCES "AiPromptVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_candidatePromptVersionId_fkey" FOREIGN KEY ("candidatePromptVersionId") REFERENCES "AiPromptVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_baselineConfigVersionId_fkey" FOREIGN KEY ("baselineConfigVersionId") REFERENCES "AiModelConfigVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_candidateConfigVersionId_fkey" FOREIGN KEY ("candidateConfigVersionId") REFERENCES "AiModelConfigVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EvaluationScenarioResult" ADD CONSTRAINT "EvaluationScenarioResult_runId_fkey" FOREIGN KEY ("runId") REFERENCES "EvaluationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EvaluationScenarioResult" ADD CONSTRAINT "EvaluationScenarioResult_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "EvaluationScenario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AiTrace" ADD CONSTRAINT "AiTrace_evaluationRunId_fkey" FOREIGN KEY ("evaluationRunId") REFERENCES "EvaluationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AiDebugCapture" ADD CONSTRAINT "AiDebugCapture_spanId_fkey" FOREIGN KEY ("spanId") REFERENCES "AiSpan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiDebugCapture" ADD CONSTRAINT "AiDebugCapture_traceId_fkey" FOREIGN KEY ("traceId") REFERENCES "AiTrace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_traceId_fkey" FOREIGN KEY ("traceId") REFERENCES "AiTrace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "IntakeMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_evaluationScenarioId_fkey" FOREIGN KEY ("evaluationScenarioId") REFERENCES "EvaluationScenario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_evaluationScenarioResultId_fkey" FOREIGN KEY ("evaluationScenarioResultId") REFERENCES "EvaluationScenarioResult"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_evaluationRunId_fkey" FOREIGN KEY ("evaluationRunId") REFERENCES "EvaluationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_promptVersionId_fkey" FOREIGN KEY ("promptVersionId") REFERENCES "AiPromptVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_modelConfigVersionId_fkey" FOREIGN KEY ("modelConfigVersionId") REFERENCES "AiModelConfigVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiFeedbackItem" ADD CONSTRAINT "AiFeedbackItem_businessUserId_fkey" FOREIGN KEY ("businessUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AdminAuditEvent" ADD CONSTRAINT "AdminAuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Default debug capture setting (disabled)
INSERT INTO "AiSystemSetting" ("key", "value", "updatedAt")
VALUES ('debug_capture', '{"mode":"disabled","retentionDays":14}'::jsonb, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
