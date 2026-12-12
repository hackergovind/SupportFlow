ALTER TABLE "Customer" ADD COLUMN "email" TEXT;

CREATE TYPE "AutomationState" AS ENUM ('PENDING', 'REPLY_READY', 'COMPLETED', 'NEEDS_REVIEW');

CREATE TABLE "TicketAutomation" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "state" "AutomationState" NOT NULL DEFAULT 'PENDING',
    "replyBody" TEXT,
    "deliveryStartedAt" TIMESTAMP(3),
    "failure" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseKey" UUID,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TicketAutomation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TicketAutomation_workspaceId_ticketId_fkey" FOREIGN KEY ("workspaceId", "ticketId") REFERENCES "Ticket"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "TicketAutomation_workspaceId_ticketId_key" ON "TicketAutomation"("workspaceId", "ticketId");
CREATE INDEX "TicketAutomation_state_nextAttemptAt_leaseUntil_idx" ON "TicketAutomation"("state", "nextAttemptAt", "leaseUntil");
