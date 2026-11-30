-- Build 10: Requester Approval & Delivery Authorization

-- New enums
CREATE TYPE "EstimationPackageStatus" AS ENUM ('AWAITING_APPROVAL', 'APPROVED', 'REVISION_REQUESTED', 'SUPERSEDED');
CREATE TYPE "EstimationDecisionType" AS ENUM ('APPROVE', 'REQUEST_REVISION', 'WITHDRAW');
CREATE TYPE "RequestHistoryEventType" AS ENUM (
  'REQUEST_SUBMITTED',
  'ASSESSMENT_STARTED',
  'ASSESSMENT_FINALIZED',
  'ESTIMATE_SUBMITTED_FOR_APPROVAL',
  'REQUESTER_APPROVED_ESTIMATE',
  'REQUESTER_REQUESTED_REVISION',
  'ARCHITECT_REASSESSMENT_STARTED',
  'REVISED_ESTIMATE_FINALIZED',
  'REQUESTER_WITHDREW_REQUEST',
  'STAGING_RECORDS_CLOSED'
);

-- Recreate IntakeRequestStatus without ESTIMATION_COMPLETE
CREATE TYPE "IntakeRequestStatus_new" AS ENUM (
  'DRAFT',
  'SUBMITTED',
  'ASSESSMENT_IN_PROGRESS',
  'PARTIALLY_ESTIMATED',
  'AWAITING_REQUESTER_APPROVAL',
  'REVISION_REQUESTED',
  'REASSESSMENT_IN_PROGRESS',
  'READY_FOR_DELIVERY_PLANNING',
  'WITHDRAWN'
);

ALTER TABLE "IntakeRequest" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "IntakeRequest"
  ALTER COLUMN "status" TYPE "IntakeRequestStatus_new"
  USING (
    CASE
      WHEN "status"::text = 'ESTIMATION_COMPLETE' THEN 'AWAITING_REQUESTER_APPROVAL'::"IntakeRequestStatus_new"
      ELSE "status"::text::"IntakeRequestStatus_new"
    END
  );
DROP TYPE "IntakeRequestStatus";
ALTER TYPE "IntakeRequestStatus_new" RENAME TO "IntakeRequestStatus";
ALTER TABLE "IntakeRequest" ALTER COLUMN "status" SET DEFAULT 'DRAFT'::"IntakeRequestStatus";

-- IntakeRequest approval / withdrawal fields
ALTER TABLE "IntakeRequest"
  ADD COLUMN "currentEstimationVersion" INTEGER,
  ADD COLUMN "approvedEstimationVersion" INTEGER,
  ADD COLUMN "approvedTotalHours" DOUBLE PRECISION,
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "withdrawnAt" TIMESTAMP(3),
  ADD COLUMN "withdrawalReason" TEXT,
  ADD COLUMN "latestRevisionReason" TEXT,
  ADD COLUMN "latestRevisionAt" TIMESTAMP(3);

CREATE INDEX "IntakeRequest_approvedAt_idx" ON "IntakeRequest"("approvedAt");

-- FlowAssessment versioning fields
ALTER TABLE "FlowAssessment"
  ADD COLUMN "estimationVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "architectRevisionResponse" TEXT;

-- Staging comments
CREATE TABLE "StagingComment" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "serviceNowId" TEXT,
  "jiraId" TEXT,
  "body" TEXT NOT NULL,
  "authorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StagingComment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StagingComment_requestId_createdAt_idx" ON "StagingComment"("requestId", "createdAt");
CREATE INDEX "StagingComment_serviceNowId_createdAt_idx" ON "StagingComment"("serviceNowId", "createdAt");
CREATE INDEX "StagingComment_jiraId_createdAt_idx" ON "StagingComment"("jiraId", "createdAt");

ALTER TABLE "StagingComment"
  ADD CONSTRAINT "StagingComment_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StagingComment"
  ADD CONSTRAINT "StagingComment_serviceNowId_fkey"
  FOREIGN KEY ("serviceNowId") REFERENCES "SERVICENOW_STG_TBL"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StagingComment"
  ADD CONSTRAINT "StagingComment_jiraId_fkey"
  FOREIGN KEY ("jiraId") REFERENCES "JIRA_STG_TBL"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StagingComment"
  ADD CONSTRAINT "StagingComment_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Estimation packages
CREATE TABLE "EstimationPackage" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "status" "EstimationPackageStatus" NOT NULL DEFAULT 'AWAITING_APPROVAL',
  "totalHours" DOUBLE PRECISION NOT NULL,
  "categoryTotals" JSONB,
  "revisionReason" TEXT,
  "finalizedById" TEXT,
  "finalizedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EstimationPackage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EstimationPackage_requestId_version_key" ON "EstimationPackage"("requestId", "version");
CREATE INDEX "EstimationPackage_requestId_status_idx" ON "EstimationPackage"("requestId", "status");
CREATE INDEX "EstimationPackage_status_createdAt_idx" ON "EstimationPackage"("status", "createdAt");

ALTER TABLE "EstimationPackage"
  ADD CONSTRAINT "EstimationPackage_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EstimationPackage"
  ADD CONSTRAINT "EstimationPackage_finalizedById_fkey"
  FOREIGN KEY ("finalizedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EstimationPackage"
  ADD CONSTRAINT "EstimationPackage_approvedById_fkey"
  FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Immutable flow snapshots
CREATE TABLE "FlowEstimationSnapshot" (
  "id" TEXT NOT NULL,
  "packageId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "flowVersion" INTEGER NOT NULL,
  "solutionApproach" TEXT NOT NULL,
  "assessmentNotes" TEXT NOT NULL,
  "assumptions" TEXT NOT NULL,
  "dependencies" TEXT NOT NULL,
  "risksConstraints" TEXT NOT NULL,
  "discoveryHours" DOUBLE PRECISION NOT NULL,
  "developmentHours" DOUBLE PRECISION NOT NULL,
  "sitHours" DOUBLE PRECISION NOT NULL,
  "uatHours" DOUBLE PRECISION NOT NULL,
  "productionHours" DOUBLE PRECISION NOT NULL,
  "totalHours" DOUBLE PRECISION NOT NULL,
  "historicalBaselineSnapshot" JSONB,
  "submissionIndicativeSnapshot" JSONB,
  "estimationAdjustmentReason" TEXT,
  "architectRevisionResponse" TEXT,
  "finalizedById" TEXT NOT NULL,
  "finalizedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FlowEstimationSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FlowEstimationSnapshot_flowId_flowVersion_key" ON "FlowEstimationSnapshot"("flowId", "flowVersion");
CREATE INDEX "FlowEstimationSnapshot_packageId_idx" ON "FlowEstimationSnapshot"("packageId");
CREATE INDEX "FlowEstimationSnapshot_requestId_flowId_idx" ON "FlowEstimationSnapshot"("requestId", "flowId");
CREATE INDEX "FlowEstimationSnapshot_assessmentId_idx" ON "FlowEstimationSnapshot"("assessmentId");

ALTER TABLE "FlowEstimationSnapshot"
  ADD CONSTRAINT "FlowEstimationSnapshot_packageId_fkey"
  FOREIGN KEY ("packageId") REFERENCES "EstimationPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FlowEstimationSnapshot"
  ADD CONSTRAINT "FlowEstimationSnapshot_assessmentId_fkey"
  FOREIGN KEY ("assessmentId") REFERENCES "FlowAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FlowEstimationSnapshot"
  ADD CONSTRAINT "FlowEstimationSnapshot_finalizedById_fkey"
  FOREIGN KEY ("finalizedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Requester decisions
CREATE TABLE "EstimationDecision" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "packageId" TEXT,
  "decision" "EstimationDecisionType" NOT NULL,
  "reason" TEXT,
  "estimationVersion" INTEGER,
  "totalHours" DOUBLE PRECISION,
  "previousStatus" TEXT NOT NULL,
  "newStatus" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EstimationDecision_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EstimationDecision_requestId_decidedAt_idx" ON "EstimationDecision"("requestId", "decidedAt");
CREATE INDEX "EstimationDecision_packageId_decidedAt_idx" ON "EstimationDecision"("packageId", "decidedAt");
CREATE INDEX "EstimationDecision_actorId_decidedAt_idx" ON "EstimationDecision"("actorId", "decidedAt");

ALTER TABLE "EstimationDecision"
  ADD CONSTRAINT "EstimationDecision_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EstimationDecision"
  ADD CONSTRAINT "EstimationDecision_packageId_fkey"
  FOREIGN KEY ("packageId") REFERENCES "EstimationPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EstimationDecision"
  ADD CONSTRAINT "EstimationDecision_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Request history
CREATE TABLE "RequestHistoryEvent" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "flowId" TEXT,
  "eventType" "RequestHistoryEventType" NOT NULL,
  "actorId" TEXT,
  "actorRole" TEXT,
  "previousStatus" TEXT,
  "newStatus" TEXT,
  "estimationVersion" INTEGER,
  "effortHours" DOUBLE PRECISION,
  "detail" TEXT,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RequestHistoryEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RequestHistoryEvent_requestId_createdAt_idx" ON "RequestHistoryEvent"("requestId", "createdAt");
CREATE INDEX "RequestHistoryEvent_eventType_createdAt_idx" ON "RequestHistoryEvent"("eventType", "createdAt");
CREATE INDEX "RequestHistoryEvent_flowId_createdAt_idx" ON "RequestHistoryEvent"("flowId", "createdAt");

ALTER TABLE "RequestHistoryEvent"
  ADD CONSTRAINT "RequestHistoryEvent_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RequestHistoryEvent"
  ADD CONSTRAINT "RequestHistoryEvent_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill existing finalized assessments into version 1 packages (no fabricated approvals)
UPDATE "FlowAssessment" AS fa
SET "estimationVersion" = 1
WHERE fa."status" = 'FINALIZED' AND fa."estimationVersion" = 0;

INSERT INTO "EstimationPackage" (
  "id",
  "requestId",
  "version",
  "status",
  "totalHours",
  "categoryTotals",
  "finalizedById",
  "finalizedAt",
  "createdAt",
  "updatedAt"
)
SELECT
  'pkg_' || r."id",
  r."id",
  1,
  'AWAITING_APPROVAL'::"EstimationPackageStatus",
  COALESCE(r."totalEstimatedHours", 0),
  r."estimationCategoryTotals",
  (
    SELECT fa."architectId"
    FROM "FlowAssessment" fa
    WHERE fa."requestId" = r."id" AND fa."status" = 'FINALIZED'
    ORDER BY fa."finalizedAt" DESC NULLS LAST
    LIMIT 1
  ),
  (
    SELECT MAX(fa."finalizedAt")
    FROM "FlowAssessment" fa
    WHERE fa."requestId" = r."id" AND fa."status" = 'FINALIZED'
  ),
  COALESCE(
    (
      SELECT MAX(fa."finalizedAt")
      FROM "FlowAssessment" fa
      WHERE fa."requestId" = r."id" AND fa."status" = 'FINALIZED'
    ),
    CURRENT_TIMESTAMP
  ),
  CURRENT_TIMESTAMP
FROM "IntakeRequest" r
WHERE r."status" = 'AWAITING_REQUESTER_APPROVAL'
  AND EXISTS (
    SELECT 1 FROM "FlowAssessment" fa
    WHERE fa."requestId" = r."id" AND fa."status" = 'FINALIZED'
  );

INSERT INTO "FlowEstimationSnapshot" (
  "id",
  "packageId",
  "requestId",
  "flowId",
  "assessmentId",
  "flowVersion",
  "solutionApproach",
  "assessmentNotes",
  "assumptions",
  "dependencies",
  "risksConstraints",
  "discoveryHours",
  "developmentHours",
  "sitHours",
  "uatHours",
  "productionHours",
  "totalHours",
  "historicalBaselineSnapshot",
  "submissionIndicativeSnapshot",
  "estimationAdjustmentReason",
  "architectRevisionResponse",
  "finalizedById",
  "finalizedAt",
  "createdAt"
)
SELECT
  'snap_' || fa."id",
  'pkg_' || fa."requestId",
  fa."requestId",
  fa."flowId",
  fa."id",
  1,
  fa."solutionApproach",
  fa."assessmentNotes",
  fa."assumptions",
  fa."dependencies",
  fa."risksConstraints",
  COALESCE(fa."discoveryHours", 0),
  COALESCE(fa."developmentHours", 0),
  COALESCE(fa."sitHours", 0),
  COALESCE(fa."uatHours", 0),
  COALESCE(fa."productionHours", 0),
  COALESCE(fa."totalHours", 0),
  fa."historicalBaselineSnapshot",
  fa."submissionIndicativeSnapshot",
  fa."estimationAdjustmentReason",
  NULL,
  fa."architectId",
  COALESCE(fa."finalizedAt", CURRENT_TIMESTAMP),
  COALESCE(fa."finalizedAt", CURRENT_TIMESTAMP)
FROM "FlowAssessment" fa
INNER JOIN "IntakeRequest" r ON r."id" = fa."requestId"
WHERE fa."status" = 'FINALIZED'
  AND r."status" = 'AWAITING_REQUESTER_APPROVAL'
  AND EXISTS (
    SELECT 1 FROM "EstimationPackage" ep
    WHERE ep."id" = 'pkg_' || fa."requestId"
  );

UPDATE "IntakeRequest" r
SET "currentEstimationVersion" = 1
WHERE r."status" = 'AWAITING_REQUESTER_APPROVAL'
  AND EXISTS (
    SELECT 1 FROM "EstimationPackage" ep
    WHERE ep."requestId" = r."id" AND ep."version" = 1
  );

INSERT INTO "RequestHistoryEvent" (
  "id",
  "requestId",
  "flowId",
  "eventType",
  "actorId",
  "actorRole",
  "previousStatus",
  "newStatus",
  "estimationVersion",
  "effortHours",
  "detail",
  "createdAt"
)
SELECT
  'hist_fin_' || fa."id",
  fa."requestId",
  fa."flowId",
  'ASSESSMENT_FINALIZED'::"RequestHistoryEventType",
  fa."architectId",
  'SOLUTION_ARCHITECT',
  'ASSESSMENT_IN_PROGRESS',
  'ESTIMATED',
  1,
  fa."totalHours",
  'Architect estimate finalized',
  COALESCE(fa."finalizedAt", CURRENT_TIMESTAMP)
FROM "FlowAssessment" fa
INNER JOIN "IntakeRequest" r ON r."id" = fa."requestId"
WHERE fa."status" = 'FINALIZED'
  AND r."status" = 'AWAITING_REQUESTER_APPROVAL';

INSERT INTO "RequestHistoryEvent" (
  "id",
  "requestId",
  "eventType",
  "actorId",
  "actorRole",
  "previousStatus",
  "newStatus",
  "estimationVersion",
  "effortHours",
  "detail",
  "createdAt"
)
SELECT
  'hist_pkg_' || ep."id",
  ep."requestId",
  'ESTIMATE_SUBMITTED_FOR_APPROVAL'::"RequestHistoryEventType",
  ep."finalizedById",
  'SOLUTION_ARCHITECT',
  'PARTIALLY_ESTIMATED',
  'AWAITING_REQUESTER_APPROVAL',
  ep."version",
  ep."totalHours",
  'Estimate submitted for requester approval',
  COALESCE(ep."finalizedAt", ep."createdAt")
FROM "EstimationPackage" ep
WHERE ep."status" = 'AWAITING_APPROVAL';
