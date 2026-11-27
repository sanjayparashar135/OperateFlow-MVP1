-- Build 4 & 5: request submission, ServiceNow/Jira staging, architect assessment

-- AlterEnum IntakeRequestStatus
ALTER TYPE "IntakeRequestStatus" ADD VALUE 'SUBMITTED';
ALTER TYPE "IntakeRequestStatus" ADD VALUE 'ASSESSMENT_IN_PROGRESS';
ALTER TYPE "IntakeRequestStatus" ADD VALUE 'PARTIALLY_ESTIMATED';
ALTER TYPE "IntakeRequestStatus" ADD VALUE 'ESTIMATION_COMPLETE';

-- CreateEnum
CREATE TYPE "FlowAssessmentStatus" AS ENUM ('PENDING_ASSESSMENT', 'ASSESSMENT_IN_PROGRESS', 'ESTIMATED');

-- CreateEnum
CREATE TYPE "AssessmentRecordStatus" AS ENUM ('DRAFT', 'FINALIZED');

-- AlterTable IntakeRequest
ALTER TABLE "IntakeRequest" ADD COLUMN "submittedAt" TIMESTAMP(3);
ALTER TABLE "IntakeRequest" ADD COLUMN "totalEstimatedHours" DOUBLE PRECISION;
ALTER TABLE "IntakeRequest" ADD COLUMN "estimationCategoryTotals" JSONB;

CREATE INDEX "IntakeRequest_status_submittedAt_idx" ON "IntakeRequest"("status", "submittedAt");

-- AlterTable IntakeFlow
ALTER TABLE "IntakeFlow" ADD COLUMN "assessmentStatus" "FlowAssessmentStatus" NOT NULL DEFAULT 'PENDING_ASSESSMENT';

CREATE INDEX "IntakeFlow_assessmentStatus_idx" ON "IntakeFlow"("assessmentStatus");

-- CreateTable SERVICENOW_STG_TBL
CREATE TABLE "SERVICENOW_STG_TBL" (
    "id" TEXT NOT NULL,
    "snowNumber" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "detailedDescription" TEXT NOT NULL,
    "requesterName" TEXT NOT NULL,
    "requesterEmail" TEXT NOT NULL,
    "projectName" TEXT NOT NULL,
    "businessPriority" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SERVICENOW_STG_TBL_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SERVICENOW_STG_TBL_snowNumber_key" ON "SERVICENOW_STG_TBL"("snowNumber");
CREATE UNIQUE INDEX "SERVICENOW_STG_TBL_requestId_key" ON "SERVICENOW_STG_TBL"("requestId");
CREATE INDEX "SERVICENOW_STG_TBL_status_createdAt_idx" ON "SERVICENOW_STG_TBL"("status", "createdAt");
CREATE INDEX "SERVICENOW_STG_TBL_projectName_idx" ON "SERVICENOW_STG_TBL"("projectName");

-- CreateTable FlowAssessment (before JIRA so optional FK can reference it)
CREATE TABLE "FlowAssessment" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "architectId" TEXT NOT NULL,
    "status" "AssessmentRecordStatus" NOT NULL DEFAULT 'DRAFT',
    "solutionApproach" TEXT NOT NULL DEFAULT '',
    "assessmentNotes" TEXT NOT NULL DEFAULT '',
    "assumptions" TEXT NOT NULL DEFAULT '',
    "dependencies" TEXT NOT NULL DEFAULT '',
    "risksConstraints" TEXT NOT NULL DEFAULT '',
    "discoveryHours" DOUBLE PRECISION,
    "developmentHours" DOUBLE PRECISION,
    "sitHours" DOUBLE PRECISION,
    "uatHours" DOUBLE PRECISION,
    "productionHours" DOUBLE PRECISION,
    "totalHours" DOUBLE PRECISION,
    "aiSuggestedDiscovery" DOUBLE PRECISION,
    "aiSuggestedDevelopment" DOUBLE PRECISION,
    "aiSuggestedSit" DOUBLE PRECISION,
    "aiSuggestedUat" DOUBLE PRECISION,
    "aiSuggestedProduction" DOUBLE PRECISION,
    "aiSuggestedTotal" DOUBLE PRECISION,
    "aiRationale" TEXT,
    "aiAssumptions" TEXT,
    "aiLimitations" TEXT,
    "aiUncertainty" TEXT,
    "aiHistoricalRefs" JSONB,
    "aiGeneratedAt" TIMESTAMP(3),
    "finalizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlowAssessment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FlowAssessment_flowId_key" ON "FlowAssessment"("flowId");
CREATE INDEX "FlowAssessment_requestId_status_idx" ON "FlowAssessment"("requestId", "status");
CREATE INDEX "FlowAssessment_architectId_updatedAt_idx" ON "FlowAssessment"("architectId", "updatedAt");
CREATE INDEX "FlowAssessment_status_updatedAt_idx" ON "FlowAssessment"("status", "updatedAt");

-- CreateTable JIRA_STG_TBL
CREATE TABLE "JIRA_STG_TBL" (
    "id" TEXT NOT NULL,
    "issueKey" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "serviceNowId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "requirementDescription" TEXT NOT NULL,
    "platform" "IntegrationPlatform" NOT NULL,
    "requestType" "FlowRequestType" NOT NULL,
    "acceptanceCriteria" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending Assessment',
    "estimatedEffortHours" DOUBLE PRECISION,
    "estimationBreakdown" JSONB,
    "assessmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JIRA_STG_TBL_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "JIRA_STG_TBL_issueKey_key" ON "JIRA_STG_TBL"("issueKey");
CREATE UNIQUE INDEX "JIRA_STG_TBL_flowId_key" ON "JIRA_STG_TBL"("flowId");
CREATE UNIQUE INDEX "JIRA_STG_TBL_assessmentId_key" ON "JIRA_STG_TBL"("assessmentId");
CREATE INDEX "JIRA_STG_TBL_requestId_createdAt_idx" ON "JIRA_STG_TBL"("requestId", "createdAt");
CREATE INDEX "JIRA_STG_TBL_serviceNowId_idx" ON "JIRA_STG_TBL"("serviceNowId");
CREATE INDEX "JIRA_STG_TBL_platform_requestType_status_idx" ON "JIRA_STG_TBL"("platform", "requestType", "status");
CREATE INDEX "JIRA_STG_TBL_status_updatedAt_idx" ON "JIRA_STG_TBL"("status", "updatedAt");

-- Foreign keys
ALTER TABLE "SERVICENOW_STG_TBL" ADD CONSTRAINT "SERVICENOW_STG_TBL_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FlowAssessment" ADD CONSTRAINT "FlowAssessment_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FlowAssessment" ADD CONSTRAINT "FlowAssessment_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "IntakeFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FlowAssessment" ADD CONSTRAINT "FlowAssessment_architectId_fkey" FOREIGN KEY ("architectId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "JIRA_STG_TBL" ADD CONSTRAINT "JIRA_STG_TBL_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JIRA_STG_TBL" ADD CONSTRAINT "JIRA_STG_TBL_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "IntakeFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JIRA_STG_TBL" ADD CONSTRAINT "JIRA_STG_TBL_serviceNowId_fkey" FOREIGN KEY ("serviceNowId") REFERENCES "SERVICENOW_STG_TBL"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JIRA_STG_TBL" ADD CONSTRAINT "JIRA_STG_TBL_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "FlowAssessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
