import type { Prisma } from "./generated/prisma/client.js";
import type { StaffSession } from "./workspaces.js";

export function recordActivity(
  tx: Prisma.TransactionClient,
  session: StaffSession,
  workspaceId: string,
  action: string,
  recordId: string,
  detail?: string,
) {
  return tx.auditEvent.create({
    data: { workspaceId, actorId: session.userId, actorName: session.user.displayName, action, recordId, detail },
  });
}
