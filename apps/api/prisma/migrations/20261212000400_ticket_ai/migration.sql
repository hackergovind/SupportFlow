CREATE TYPE "AnalysisStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');
CREATE TYPE "DraftStatus" AS ENUM ('DRAFT', 'APPROVED', 'DISCARDED');

CREATE TABLE "Analysis" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "model" TEXT,
    "promptVersion" TEXT NOT NULL,
    "result" JSONB,
    "failure" TEXT,
    "leaseKey" UUID,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "Analysis_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Analysis_workspaceId_ticketId_fkey" FOREIGN KEY ("workspaceId", "ticketId") REFERENCES "Ticket"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Analysis_workspaceId_ticketId_createdAt_idx" ON "Analysis"("workspaceId", "ticketId", "createdAt");
CREATE INDEX "Analysis_status_leaseUntil_createdAt_idx" ON "Analysis"("status", "leaseUntil", "createdAt");

CREATE TABLE "ReplyDraft" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "status" "DraftStatus" NOT NULL DEFAULT 'DRAFT',
    "messageId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReplyDraft_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReplyDraft_workspaceId_ticketId_fkey" FOREIGN KEY ("workspaceId", "ticketId") REFERENCES "Ticket"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ReplyDraft_workspaceId_ticketId_createdAt_idx" ON "ReplyDraft"("workspaceId", "ticketId", "createdAt");

CREATE TABLE "AiUsage" (
    "workspaceId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "requests" INTEGER NOT NULL,
    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("workspaceId", "day"),
    CONSTRAINT "AiUsage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
