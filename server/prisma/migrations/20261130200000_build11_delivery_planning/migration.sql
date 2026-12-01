-- Build 11: Intelligent Delivery Planning & Resource Allocation

-- Extend IntakeRequestStatus with ASSIGNED_FOR_DELIVERY
ALTER TYPE "IntakeRequestStatus" ADD VALUE IF NOT EXISTS 'ASSIGNED_FOR_DELIVERY';

-- Extend RequestHistoryEventType
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'DELIVERY_ASSIGNED';
ALTER TYPE "RequestHistoryEventType" ADD VALUE IF NOT EXISTS 'DELIVERY_PLANNING_RESET';

-- New enums
DO $$ BEGIN
  CREATE TYPE "SkillProficiency" AS ENUM ('INTERMEDIATE', 'ADVANCED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ResourceAllocationKind" AS ENUM ('BASELINE_WORKLOAD', 'DELIVERY_ASSIGNMENT', 'PLANNED_LEAVE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "DeliveryPlanStatus" AS ENUM ('UNPLANNED', 'ASSIGNED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- DeliveryResource
CREATE TABLE IF NOT EXISTS "DeliveryResource" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "dailyCapacityHours" DOUBLE PRECISION NOT NULL DEFAULT 6,
  "demoKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryResource_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryResource_userId_key" ON "DeliveryResource"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryResource_demoKey_key" ON "DeliveryResource"("demoKey");
CREATE INDEX IF NOT EXISTS "DeliveryResource_isActive_displayName_idx" ON "DeliveryResource"("isActive", "displayName");

-- DeliveryResourceSkill
CREATE TABLE IF NOT EXISTS "DeliveryResourceSkill" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "technology" "IntegrationPlatform" NOT NULL,
  "proficiency" "SkillProficiency" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryResourceSkill_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryResourceSkill_resourceId_technology_key" ON "DeliveryResourceSkill"("resourceId", "technology");
CREATE INDEX IF NOT EXISTS "DeliveryResourceSkill_technology_proficiency_idx" ON "DeliveryResourceSkill"("technology", "proficiency");

-- ResourceUnavailability
CREATE TABLE IF NOT EXISTS "ResourceUnavailability" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "startDate" DATE NOT NULL,
  "endDate" DATE NOT NULL,
  "reason" TEXT NOT NULL,
  "isDemoBaseline" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ResourceUnavailability_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ResourceUnavailability_resourceId_startDate_endDate_idx" ON "ResourceUnavailability"("resourceId", "startDate", "endDate");
CREATE INDEX IF NOT EXISTS "ResourceUnavailability_isDemoBaseline_idx" ON "ResourceUnavailability"("isDemoBaseline");

-- DeliveryPlanningRecommendation (created before DeliveryPlan for FK order)
CREATE TABLE IF NOT EXISTS "DeliveryPlanningRecommendation" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "resourceId" TEXT,
  "aiGenerationStatus" TEXT NOT NULL DEFAULT 'NOT_GENERATED',
  "aiGenerationStartedAt" TIMESTAMP(3),
  "aiGenerationError" TEXT,
  "approvedEstimationVersion" INTEGER NOT NULL,
  "candidateContextHash" TEXT NOT NULL DEFAULT '',
  "candidateContext" JSONB,
  "recommendedResourceId" TEXT,
  "recommendationExplanation" TEXT,
  "considerations" JSONB,
  "risksOrDependencies" JSONB,
  "promptVersion" TEXT,
  "modelConfigVersion" TEXT,
  "model" TEXT,
  "generatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryPlanningRecommendation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryPlanningRecommendation_flowId_key" ON "DeliveryPlanningRecommendation"("flowId");
CREATE INDEX IF NOT EXISTS "DeliveryPlanningRecommendation_requestId_idx" ON "DeliveryPlanningRecommendation"("requestId");
CREATE INDEX IF NOT EXISTS "DeliveryPlanningRecommendation_aiGenerationStatus_idx" ON "DeliveryPlanningRecommendation"("aiGenerationStatus");
CREATE INDEX IF NOT EXISTS "DeliveryPlanningRecommendation_recommendedResourceId_idx" ON "DeliveryPlanningRecommendation"("recommendedResourceId");

-- DeliveryPlan
CREATE TABLE IF NOT EXISTS "DeliveryPlan" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "status" "DeliveryPlanStatus" NOT NULL DEFAULT 'UNPLANNED',
  "approvedEstimationVersion" INTEGER NOT NULL,
  "approvedEffortHours" DOUBLE PRECISION NOT NULL,
  "resourceId" TEXT,
  "plannedStartDate" DATE,
  "plannedCompletionDate" DATE,
  "targetGoLiveDate" DATE,
  "goLiveFeasible" BOOLEAN,
  "planningJustification" TEXT,
  "recommendationId" TEXT,
  "assignedById" TEXT,
  "assignedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryPlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryPlan_flowId_key" ON "DeliveryPlan"("flowId");
CREATE INDEX IF NOT EXISTS "DeliveryPlan_requestId_status_idx" ON "DeliveryPlan"("requestId", "status");
CREATE INDEX IF NOT EXISTS "DeliveryPlan_resourceId_status_idx" ON "DeliveryPlan"("resourceId", "status");
CREATE INDEX IF NOT EXISTS "DeliveryPlan_status_plannedStartDate_idx" ON "DeliveryPlan"("status", "plannedStartDate");
CREATE INDEX IF NOT EXISTS "DeliveryPlan_assignedAt_idx" ON "DeliveryPlan"("assignedAt");

-- ResourceAllocation
CREATE TABLE IF NOT EXISTS "ResourceAllocation" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "kind" "ResourceAllocationKind" NOT NULL,
  "title" TEXT NOT NULL,
  "startDate" DATE NOT NULL,
  "endDate" DATE NOT NULL,
  "allocatedHours" DOUBLE PRECISION NOT NULL,
  "technology" "IntegrationPlatform",
  "requestId" TEXT,
  "flowId" TEXT,
  "deliveryPlanId" TEXT,
  "isDemoBaseline" BOOLEAN NOT NULL DEFAULT false,
  "isDemoResetEligible" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ResourceAllocation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ResourceAllocation_deliveryPlanId_key" ON "ResourceAllocation"("deliveryPlanId");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_resourceId_startDate_endDate_idx" ON "ResourceAllocation"("resourceId", "startDate", "endDate");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_kind_startDate_idx" ON "ResourceAllocation"("kind", "startDate");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_requestId_idx" ON "ResourceAllocation"("requestId");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_flowId_idx" ON "ResourceAllocation"("flowId");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_isDemoBaseline_idx" ON "ResourceAllocation"("isDemoBaseline");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_isDemoResetEligible_idx" ON "ResourceAllocation"("isDemoResetEligible");

-- Foreign keys
DO $$ BEGIN
  ALTER TABLE "DeliveryResource" ADD CONSTRAINT "DeliveryResource_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryResourceSkill" ADD CONSTRAINT "DeliveryResourceSkill_resourceId_fkey"
    FOREIGN KEY ("resourceId") REFERENCES "DeliveryResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ResourceUnavailability" ADD CONSTRAINT "ResourceUnavailability_resourceId_fkey"
    FOREIGN KEY ("resourceId") REFERENCES "DeliveryResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPlanningRecommendation" ADD CONSTRAINT "DeliveryPlanningRecommendation_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPlanningRecommendation" ADD CONSTRAINT "DeliveryPlanningRecommendation_flowId_fkey"
    FOREIGN KEY ("flowId") REFERENCES "IntakeFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPlanningRecommendation" ADD CONSTRAINT "DeliveryPlanningRecommendation_resourceId_fkey"
    FOREIGN KEY ("resourceId") REFERENCES "DeliveryResource"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPlan" ADD CONSTRAINT "DeliveryPlan_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPlan" ADD CONSTRAINT "DeliveryPlan_flowId_fkey"
    FOREIGN KEY ("flowId") REFERENCES "IntakeFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPlan" ADD CONSTRAINT "DeliveryPlan_resourceId_fkey"
    FOREIGN KEY ("resourceId") REFERENCES "DeliveryResource"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPlan" ADD CONSTRAINT "DeliveryPlan_assignedById_fkey"
    FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPlan" ADD CONSTRAINT "DeliveryPlan_recommendationId_fkey"
    FOREIGN KEY ("recommendationId") REFERENCES "DeliveryPlanningRecommendation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ResourceAllocation" ADD CONSTRAINT "ResourceAllocation_resourceId_fkey"
    FOREIGN KEY ("resourceId") REFERENCES "DeliveryResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ResourceAllocation" ADD CONSTRAINT "ResourceAllocation_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ResourceAllocation" ADD CONSTRAINT "ResourceAllocation_flowId_fkey"
    FOREIGN KEY ("flowId") REFERENCES "IntakeFlow"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ResourceAllocation" ADD CONSTRAINT "ResourceAllocation_deliveryPlanId_fkey"
    FOREIGN KEY ("deliveryPlanId") REFERENCES "DeliveryPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ResourceAllocation" ADD CONSTRAINT "ResourceAllocation_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
