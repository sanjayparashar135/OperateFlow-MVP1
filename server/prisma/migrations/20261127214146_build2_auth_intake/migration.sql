-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('REQUESTER', 'SOLUTION_ARCHITECT', 'PROJECT_MANAGER', 'ADMINISTRATOR');

-- CreateEnum
CREATE TYPE "FieldScope" AS ENUM ('PROJECT', 'FLOW');

-- CreateEnum
CREATE TYPE "IntegrationPlatform" AS ENUM ('OIC', 'OMFT');

-- CreateEnum
CREATE TYPE "FlowRequestType" AS ENUM ('NEW', 'ENHANCEMENT');

-- CreateEnum
CREATE TYPE "RequiredMode" AS ENUM ('MANDATORY', 'OPTIONAL', 'CONDITIONAL');

-- CreateEnum
CREATE TYPE "FieldDataType" AS ENUM ('STRING', 'TEXT', 'DATE', 'ENUM', 'MULTI_ENUM', 'BOOLEAN');

-- CreateEnum
CREATE TYPE "IntakeRequestStatus" AS ENUM ('DRAFT');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "canAccessObservability" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntakeTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "IntakeTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntakeTemplateField" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "scope" "FieldScope" NOT NULL,
    "platform" "IntegrationPlatform",
    "requestType" "FlowRequestType",
    "groupKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "dataType" "FieldDataType" NOT NULL,
    "allowedValues" JSONB,
    "requiredMode" "RequiredMode" NOT NULL,
    "condition" JSONB,
    "displayOrder" INTEGER NOT NULL,
    "aiGuidance" TEXT NOT NULL DEFAULT '',
    "exampleText" TEXT NOT NULL DEFAULT '',
    "validationRules" JSONB,
    "systemManaged" BOOLEAN NOT NULL DEFAULT false,
    "structurallyEssential" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "IntakeTemplateField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntakeRequest" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "status" "IntakeRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "templateId" TEXT NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "requesterId" TEXT NOT NULL,
    "projectValues" JSONB NOT NULL DEFAULT '{}',
    "completenessPercent" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntakeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntakeFlow" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "flowKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" "IntegrationPlatform" NOT NULL,
    "requestType" "FlowRequestType" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "values" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntakeFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginRateLimit" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blockedUntil" TIMESTAMP(3),

    CONSTRAINT "LoginRateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "IntakeTemplate_key_isPublished_idx" ON "IntakeTemplate"("key", "isPublished");

-- CreateIndex
CREATE UNIQUE INDEX "IntakeTemplate_key_version_key" ON "IntakeTemplate"("key", "version");

-- CreateIndex
CREATE INDEX "IntakeTemplateField_templateId_displayOrder_idx" ON "IntakeTemplateField"("templateId", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "IntakeTemplateField_templateId_fieldKey_scope_platform_requ_key" ON "IntakeTemplateField"("templateId", "fieldKey", "scope", "platform", "requestType");

-- CreateIndex
CREATE UNIQUE INDEX "IntakeRequest_publicId_key" ON "IntakeRequest"("publicId");

-- CreateIndex
CREATE INDEX "IntakeRequest_requesterId_status_idx" ON "IntakeRequest"("requesterId", "status");

-- CreateIndex
CREATE INDEX "IntakeRequest_status_updatedAt_idx" ON "IntakeRequest"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "IntakeFlow_requestId_sortOrder_idx" ON "IntakeFlow"("requestId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "IntakeFlow_requestId_flowKey_key" ON "IntakeFlow"("requestId", "flowKey");

-- CreateIndex
CREATE UNIQUE INDEX "LoginRateLimit_key_key" ON "LoginRateLimit"("key");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeTemplateField" ADD CONSTRAINT "IntakeTemplateField_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "IntakeTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeRequest" ADD CONSTRAINT "IntakeRequest_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "IntakeTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeRequest" ADD CONSTRAINT "IntakeRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeFlow" ADD CONSTRAINT "IntakeFlow_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "IntakeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
