-- Build 12: Delivery Execution, Escalations, Operations Lead

-- Extend UserRole
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'OPERATIONS_LEAD';

-- Extend IntakeRequestStatus with delivery execution stages
ALTER TYPE "IntakeRequestStatus" ADD VALUE IF NOT EXISTS 'DEVELOPMENT_IN_PROGRESS';
ALTER TYPE "IntakeRequestStatus" ADD VALUE IF NOT EXISTS 'UNIT_TESTING_IN_PROGRESS';
ALTER TYPE "IntakeRequestStatus" ADD VALUE IF NOT EXISTS 'READY_FOR_SIT';
ALTER TYPE "IntakeRequestStatus" ADD VALUE IF NOT EXISTS 'SIT_IN_PROGRESS';
ALTER TYPE "IntakeRequestStatus" ADD VALUE IF NOT EXISTS 'UAT_IN_PROGRESS';
ALTER TYPE "IntakeRequestStatus" ADD VALUE IF NOT EXISTS 'PRODUCTION_DEPLOYED';
ALTER TYPE "IntakeRequestStatus" ADD VALUE IF NOT EXISTS 'DELIVERY_COMPLETE';

-- Extend RequestHistoryEventType
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'DEVELOPMENT_STARTED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'UNIT_TESTING_STARTED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'RETURNED_TO_DEVELOPMENT';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'DEVELOPMENT_COMPLETED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'OPERATIONS_HANDOVER';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'BLOCKER_REPORTED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'ESCALATION_ROUTED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'TECHNICAL_GUIDANCE_PROVIDED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'DEVELOPER_VERIFICATION';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'RESOLUTION_CONFIRMED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'SIT_STARTED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'SIT_COMPLETED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'UAT_STARTED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'UAT_COMPLETED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'DEVELOPER_ASSISTANCE_REQUESTED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'OPERATIONS_VERIFICATION';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'PRODUCTION_DEPLOYMENT_CONFIRMED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'DELIVERY_COMPLETED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'DEMO_DELIVERY_RESET';

-- Extend DeliveryPlanStatus
ALTER TYPE "DeliveryPlanStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';

-- New enums
DO $$ BEGIN
  CREATE TYPE "FlowExecutionStage" AS ENUM (
    'ASSIGNED_FOR_DELIVERY',
    'DEVELOPMENT_IN_PROGRESS',
    'UNIT_TESTING_IN_PROGRESS',
    'DEVELOPMENT_COMPLETE',
    'READY_FOR_SIT',
    'SIT_IN_PROGRESS',
    'SIT_COMPLETE',
    'UAT_IN_PROGRESS',
    'UAT_COMPLETE',
    'PRODUCTION_DEPLOYED',
    'DELIVERY_COMPLETE'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "DeliveryExecutionCycleStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'RESET');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "DeliveryEscalationStatus" AS ENUM (
    'OPEN',
    'AWAITING_LEAD_RESPONSE',
    'AWAITING_DEVELOPER_VERIFICATION',
    'AWAITING_OPS_VERIFICATION',
    'RESOLVED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "DeliveryEscalationOrigin" AS ENUM (
    'DEVELOPER_BLOCKER',
    'OPERATIONS_ASSISTANCE'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "EscalationEventKind" AS ENUM (
    'BLOCKER_REPORTED',
    'AI_BLOCKER_ANALYSIS',
    'LEAD_GUIDANCE',
    'DEVELOPER_STILL_BLOCKED',
    'DEVELOPER_CONFIRMED_RESOLUTION',
    'AI_RESOLUTION_UPDATE',
    'OPS_ASSISTANCE_REQUESTED',
    'OPS_VERIFIED_RESOLUTION',
    'OPS_STILL_BLOCKED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "EscalationAiCommunicationKind" AS ENUM (
    'BLOCKER_ANALYSIS',
    'RESOLUTION_UPDATE'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "EscalationAiGenerationStatus" AS ENUM (
    'PENDING',
    'GENERATING',
    'GENERATED',
    'FAILED',
    'STALE'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- DeliveryExecutionCycle
CREATE TABLE IF NOT EXISTS "DeliveryExecutionCycle" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "deliveryPlanId" TEXT NOT NULL,
  "cycleNumber" INTEGER NOT NULL,
  "status" "DeliveryExecutionCycleStatus" NOT NULL DEFAULT 'ACTIVE',
  "stage" "FlowExecutionStage" NOT NULL DEFAULT 'ASSIGNED_FOR_DELIVERY',
  "version" INTEGER NOT NULL DEFAULT 1,
  "developerResourceId" TEXT,
  "operationsOwnerId" TEXT,
  "interruptedStage" "FlowExecutionStage",
  "isBlocked" BOOLEAN NOT NULL DEFAULT false,
  "developmentCompletedAt" TIMESTAMP(3),
  "handedOverAt" TIMESTAMP(3),
  "productionDeployedAt" TIMESTAMP(3),
  "deliveryCompletedAt" TIMESTAMP(3),
  "completionNotes" TEXT,
  "isDemoResetEligible" BOOLEAN NOT NULL DEFAULT false,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "resetAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryExecutionCycle_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryExecutionCycle_flowId_cycleNumber_key"
  ON "DeliveryExecutionCycle"("flowId", "cycleNumber");
CREATE INDEX IF NOT EXISTS "DeliveryExecutionCycle_flowId_status_idx"
  ON "DeliveryExecutionCycle"("flowId", "status");
CREATE INDEX IF NOT EXISTS "DeliveryExecutionCycle_requestId_status_idx"
  ON "DeliveryExecutionCycle"("requestId", "status");
CREATE INDEX IF NOT EXISTS "DeliveryExecutionCycle_operationsOwnerId_stage_idx"
  ON "DeliveryExecutionCycle"("operationsOwnerId", "stage");
CREATE INDEX IF NOT EXISTS "DeliveryExecutionCycle_developerResourceId_status_idx"
  ON "DeliveryExecutionCycle"("developerResourceId", "status");
CREATE INDEX IF NOT EXISTS "DeliveryExecutionCycle_stage_status_idx"
  ON "DeliveryExecutionCycle"("stage", "status");
CREATE INDEX IF NOT EXISTS "DeliveryExecutionCycle_isDemoResetEligible_idx"
  ON "DeliveryExecutionCycle"("isDemoResetEligible");
CREATE INDEX IF NOT EXISTS "DeliveryExecutionCycle_isBlocked_idx"
  ON "DeliveryExecutionCycle"("isBlocked");

-- DeliveryEscalation
CREATE TABLE IF NOT EXISTS "DeliveryEscalation" (
  "id" TEXT NOT NULL,
  "executionCycleId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "status" "DeliveryEscalationStatus" NOT NULL DEFAULT 'OPEN',
  "origin" "DeliveryEscalationOrigin" NOT NULL,
  "interruptedStage" "FlowExecutionStage" NOT NULL,
  "reporterId" TEXT NOT NULL,
  "assignedDeveloperUserId" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "resolvedAt" TIMESTAMP(3),
  "resolvedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryEscalation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DeliveryEscalation_executionCycleId_isActive_idx"
  ON "DeliveryEscalation"("executionCycleId", "isActive");
CREATE INDEX IF NOT EXISTS "DeliveryEscalation_flowId_isActive_idx"
  ON "DeliveryEscalation"("flowId", "isActive");
CREATE INDEX IF NOT EXISTS "DeliveryEscalation_requestId_status_idx"
  ON "DeliveryEscalation"("requestId", "status");
CREATE INDEX IF NOT EXISTS "DeliveryEscalation_status_updatedAt_idx"
  ON "DeliveryEscalation"("status", "updatedAt");
CREATE INDEX IF NOT EXISTS "DeliveryEscalation_assignedDeveloperUserId_status_idx"
  ON "DeliveryEscalation"("assignedDeveloperUserId", "status");
CREATE INDEX IF NOT EXISTS "DeliveryEscalation_origin_status_idx"
  ON "DeliveryEscalation"("origin", "status");

-- DeliveryEscalationEvent
CREATE TABLE IF NOT EXISTS "DeliveryEscalationEvent" (
  "id" TEXT NOT NULL,
  "escalationId" TEXT NOT NULL,
  "kind" "EscalationEventKind" NOT NULL,
  "actorId" TEXT,
  "technicalBody" TEXT,
  "businessBody" TEXT,
  "isTechnicalRestricted" BOOLEAN NOT NULL DEFAULT false,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeliveryEscalationEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DeliveryEscalationEvent_escalationId_createdAt_idx"
  ON "DeliveryEscalationEvent"("escalationId", "createdAt");
CREATE INDEX IF NOT EXISTS "DeliveryEscalationEvent_kind_createdAt_idx"
  ON "DeliveryEscalationEvent"("kind", "createdAt");

-- DeliveryEscalationAiCommunication
CREATE TABLE IF NOT EXISTS "DeliveryEscalationAiCommunication" (
  "id" TEXT NOT NULL,
  "escalationId" TEXT NOT NULL,
  "executionCycleId" TEXT NOT NULL,
  "eventId" TEXT,
  "kind" "EscalationAiCommunicationKind" NOT NULL,
  "technicalSummary" TEXT,
  "businessUpdate" TEXT,
  "generationStatus" "EscalationAiGenerationStatus" NOT NULL DEFAULT 'PENDING',
  "generationError" TEXT,
  "promptVersion" TEXT,
  "modelConfigVersion" TEXT,
  "model" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "generatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryEscalationAiCommunication_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryEscalationAiCommunication_eventId_key"
  ON "DeliveryEscalationAiCommunication"("eventId");
CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryEscalationAiCommunication_idempotencyKey_key"
  ON "DeliveryEscalationAiCommunication"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "DeliveryEscalationAiCommunication_escalationId_kind_idx"
  ON "DeliveryEscalationAiCommunication"("escalationId", "kind");
CREATE INDEX IF NOT EXISTS "DeliveryEscalationAiCommunication_executionCycleId_generationStatus_idx"
  ON "DeliveryEscalationAiCommunication"("executionCycleId", "generationStatus");
CREATE INDEX IF NOT EXISTS "DeliveryEscalationAiCommunication_generationStatus_createdAt_idx"
  ON "DeliveryEscalationAiCommunication"("generationStatus", "createdAt");

-- Foreign keys
DO $$ BEGIN
  ALTER TABLE "DeliveryExecutionCycle" ADD CONSTRAINT "DeliveryExecutionCycle_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryExecutionCycle" ADD CONSTRAINT "DeliveryExecutionCycle_flowId_fkey"
    FOREIGN KEY ("flowId") REFERENCES "IntakeFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryExecutionCycle" ADD CONSTRAINT "DeliveryExecutionCycle_deliveryPlanId_fkey"
    FOREIGN KEY ("deliveryPlanId") REFERENCES "DeliveryPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryExecutionCycle" ADD CONSTRAINT "DeliveryExecutionCycle_developerResourceId_fkey"
    FOREIGN KEY ("developerResourceId") REFERENCES "DeliveryResource"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryExecutionCycle" ADD CONSTRAINT "DeliveryExecutionCycle_operationsOwnerId_fkey"
    FOREIGN KEY ("operationsOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalation" ADD CONSTRAINT "DeliveryEscalation_executionCycleId_fkey"
    FOREIGN KEY ("executionCycleId") REFERENCES "DeliveryExecutionCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalation" ADD CONSTRAINT "DeliveryEscalation_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalation" ADD CONSTRAINT "DeliveryEscalation_flowId_fkey"
    FOREIGN KEY ("flowId") REFERENCES "IntakeFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalation" ADD CONSTRAINT "DeliveryEscalation_reporterId_fkey"
    FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalation" ADD CONSTRAINT "DeliveryEscalation_assignedDeveloperUserId_fkey"
    FOREIGN KEY ("assignedDeveloperUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalationEvent" ADD CONSTRAINT "DeliveryEscalationEvent_escalationId_fkey"
    FOREIGN KEY ("escalationId") REFERENCES "DeliveryEscalation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalationEvent" ADD CONSTRAINT "DeliveryEscalationEvent_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalationAiCommunication" ADD CONSTRAINT "DeliveryEscalationAiCommunication_escalationId_fkey"
    FOREIGN KEY ("escalationId") REFERENCES "DeliveryEscalation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalationAiCommunication" ADD CONSTRAINT "DeliveryEscalationAiCommunication_executionCycleId_fkey"
    FOREIGN KEY ("executionCycleId") REFERENCES "DeliveryExecutionCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryEscalationAiCommunication" ADD CONSTRAINT "DeliveryEscalationAiCommunication_eventId_fkey"
    FOREIGN KEY ("eventId") REFERENCES "DeliveryEscalationEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Backfill: ASSIGNED plans without an ACTIVE execution cycle get cycleNumber=1 ACTIVE
INSERT INTO "DeliveryExecutionCycle" (
  "id",
  "requestId",
  "flowId",
  "deliveryPlanId",
  "cycleNumber",
  "status",
  "stage",
  "version",
  "developerResourceId",
  "isDemoResetEligible",
  "startedAt",
  "createdAt",
  "updatedAt"
)
SELECT
  'cx' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 22),
  dp."requestId",
  dp."flowId",
  dp."id",
  1,
  'ACTIVE',
  'ASSIGNED_FOR_DELIVERY',
  1,
  dp."resourceId",
  COALESCE(ra."isDemoResetEligible", false),
  COALESCE(dp."assignedAt", CURRENT_TIMESTAMP),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "DeliveryPlan" dp
LEFT JOIN "ResourceAllocation" ra ON ra."deliveryPlanId" = dp."id"
WHERE dp."status" = 'ASSIGNED'
  AND NOT EXISTS (
    SELECT 1
    FROM "DeliveryExecutionCycle" c
    WHERE c."deliveryPlanId" = dp."id"
      AND c."status" = 'ACTIVE'
  );
