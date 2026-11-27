-- AlterTable
ALTER TABLE "IntakeRequest" ADD COLUMN "contentRevision" INTEGER NOT NULL DEFAULT 0;

-- CreateEnum
CREATE TYPE "ConversationMessageRole" AS ENUM ('USER', 'ASSISTANT', 'SYSTEM');

-- CreateEnum
CREATE TYPE "AiTraceStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED', 'PARTIAL');

-- CreateEnum
CREATE TYPE "AiSpanStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "IntakeConversation" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntakeConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntakeMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" "ConversationMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntakeMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiTrace" (
    "id" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "requestId" TEXT,
    "userId" TEXT NOT NULL,
    "workflowName" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "status" "AiTraceStatus" NOT NULL DEFAULT 'RUNNING',
    "llmCallCount" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedInputTokens" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostUsd" DOUBLE PRECISION,
    "estimatedCostCad" DOUBLE PRECISION,
    "errorCategory" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiTrace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiSpan" (
    "id" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "parentSpanId" TEXT,
    "name" TEXT NOT NULL,
    "operationType" TEXT NOT NULL,
    "model" TEXT,
    "promptVersion" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedInputTokens" INTEGER NOT NULL DEFAULT 0,
    "reasoningTokens" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostUsd" DOUBLE PRECISION,
    "estimatedCostCad" DOUBLE PRECISION,
    "status" "AiSpanStatus" NOT NULL DEFAULT 'RUNNING',
    "retryAttempt" INTEGER NOT NULL DEFAULT 0,
    "errorSanitized" TEXT,
    "metadata" JSONB,

    CONSTRAINT "AiSpan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IntakeConversation_requestId_updatedAt_idx" ON "IntakeConversation"("requestId", "updatedAt");

-- CreateIndex
CREATE INDEX "IntakeMessage_conversationId_createdAt_idx" ON "IntakeMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "AiTrace_startedAt_idx" ON "AiTrace"("startedAt");

-- CreateIndex
CREATE INDEX "AiTrace_userId_startedAt_idx" ON "AiTrace"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "AiTrace_requestId_startedAt_idx" ON "AiTrace"("requestId", "startedAt");

-- CreateIndex
CREATE INDEX "AiTrace_status_startedAt_idx" ON "AiTrace"("status", "startedAt");

-- CreateIndex
CREATE INDEX "AiTrace_workflowName_startedAt_idx" ON "AiTrace"("workflowName", "startedAt");

-- CreateIndex
CREATE INDEX "AiSpan_traceId_startedAt_idx" ON "AiSpan"("traceId", "startedAt");

-- CreateIndex
CREATE INDEX "AiSpan_parentSpanId_idx" ON "AiSpan"("parentSpanId");

-- CreateIndex
CREATE INDEX "AiSpan_name_startedAt_idx" ON "AiSpan"("name", "startedAt");

-- AddForeignKey
ALTER TABLE "IntakeConversation" ADD CONSTRAINT "IntakeConversation_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeMessage" ADD CONSTRAINT "IntakeMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "IntakeConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiTrace" ADD CONSTRAINT "AiTrace_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiTrace" ADD CONSTRAINT "AiTrace_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiSpan" ADD CONSTRAINT "AiSpan_traceId_fkey" FOREIGN KEY ("traceId") REFERENCES "AiTrace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiSpan" ADD CONSTRAINT "AiSpan_parentSpanId_fkey" FOREIGN KEY ("parentSpanId") REFERENCES "AiSpan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
