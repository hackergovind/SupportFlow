import { analysisPromptVersion } from "./ai-provider.js";
import { Database } from "./database.js";
import { Category, Priority } from "./generated/prisma/client.js";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/not_configured");
if (!["127.0.0.1", "localhost"].includes(database.hostname) || !database.pathname.endsWith("_demo")) {
  throw new Error("Demo seed data requires a local database with a name ending in _demo.");
}

const db = new Database();

try {
  const issuer = "http://127.0.0.1:4402";
  const user = await db.user.upsert({
    where: { issuer_subject: { issuer, subject: "Avery" } },
    create: { issuer, subject: "Avery", displayName: "Avery", verifiedEmail: "avery@supportflow.example" },
    update: {},
  });
  const existing = await db.membership.findFirst({
    where: { userId: user.id, workspace: { name: "Demo · Northwind Support" } },
  });
  if (!existing) {
    await db.$transaction(async tx => {
      const workspace = await tx.workspace.create({
        data: { name: "Demo · Northwind Support", memberships: { create: { userId: user.id, role: "OWNER" } } },
      });
      const customer = await tx.customer.create({ data: { name: "Demo Customer", workspaceId: workspace.id } });
      const cases = [
        { subject: "Duplicate payment on invoice", description: "The Customer reported two charges for a single invoice.", category: Category.BILLING, priority: Priority.HIGH },
        { subject: "Refund follow-up for duplicate invoice", description: "The Customer asked about an earlier duplicate invoice report.", category: Category.REFUND, priority: Priority.MEDIUM },
        { subject: "Cannot open account settings", description: "The Customer reported that their account page will not load.", category: Category.ACCOUNT, priority: Priority.LOW },
      ];
      for (const ticket of cases) {
        await tx.ticket.create({ data: {
          ...ticket, workspaceId: workspace.id, customerId: customer.id,
          analyses: { create: { promptVersion: analysisPromptVersion } },
        } });
      }
    });
  }
} finally {
  await db.$disconnect();
}
