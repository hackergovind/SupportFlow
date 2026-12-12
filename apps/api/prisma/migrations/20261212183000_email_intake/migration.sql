CREATE UNIQUE INDEX "Customer_workspaceId_email_key" ON "Customer"("workspaceId", "email");

CREATE TABLE "InboundEmail" (
    "id" UUID NOT NULL,
    "account" TEXT NOT NULL,
    "mailbox" TEXT NOT NULL,
    "uidValidity" TEXT NOT NULL,
    "uid" INTEGER NOT NULL,
    "messageId" TEXT,
    "workspaceId" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InboundEmail_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InboundEmail_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "InboundEmail_workspaceId_ticketId_fkey" FOREIGN KEY ("workspaceId", "ticketId") REFERENCES "Ticket"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "InboundEmail_ticketId_key" ON "InboundEmail"("ticketId");
CREATE UNIQUE INDEX "InboundEmail_account_mailbox_uidValidity_uid_key" ON "InboundEmail"("account", "mailbox", "uidValidity", "uid");
CREATE UNIQUE INDEX "InboundEmail_workspaceId_ticketId_key" ON "InboundEmail"("workspaceId", "ticketId");
CREATE INDEX "InboundEmail_workspaceId_receivedAt_idx" ON "InboundEmail"("workspaceId", "receivedAt");
