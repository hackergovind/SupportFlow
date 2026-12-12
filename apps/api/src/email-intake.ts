import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { analysisPromptVersion } from "./ai-provider.js";
import { Database } from "./database.js";
import { Prisma } from "./generated/prisma/client.js";

const mailbox = "SupportFlow";
const processedLabel = "SupportFlow/Processed";
const maxMessageBytes = 1_000_000;

@Injectable()
export class EmailIntake implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailIntake.name);
  private timer?: NodeJS.Timeout;
  private working = false;

  constructor(@Inject(Database) private readonly db: Database) {}

  onModuleInit() {
    if (process.env.INBOUND_EMAIL_ENABLED !== "1") return;
    this.timer = setInterval(() => void this.poll(), 30_000);
    this.timer.unref();
    void this.poll();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private async targetWorkspace() {
    const id = process.env.INBOUND_EMAIL_WORKSPACE_ID;
    if (id) {
      const workspace = await this.db.workspace.findUnique({ where: { id }, select: { id: true } });
      if (!workspace) throw new Error("Configured intake Workspace does not exist.");
      return workspace.id;
    }
    const name = process.env.INBOUND_EMAIL_WORKSPACE_NAME;
    if (!name) throw new Error("Set an intake Workspace ID or exact name.");
    const workspaces = await this.db.workspace.findMany({ where: { name }, select: { id: true }, take: 2 });
    if (workspaces.length !== 1) throw new Error("Intake Workspace name must match exactly one Workspace.");
    return workspaces[0].id;
  }

  private async createTicket(workspaceId: string, uidValidity: string, uid: number, source: Buffer) {
    const parsed = await simpleParser(source, { skipHtmlToText: false, skipTextToHtml: true });
    const sender = parsed.from?.value[0];
    const email = sender?.address?.trim().toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
    const controlledSelfTest = parsed.headers.get("x-supportflow-test") === "assignment-check";
    if ((email === process.env.AUTO_REPLY_SMTP_USER?.toLowerCase() && !controlledSelfTest) ||
        /^(?:no-?reply|mailer-daemon|postmaster)@/i.test(email) ||
        parsed.headers.get("auto-submitted") || parsed.headers.get("list-id")) return false;
    const subject = (parsed.subject?.trim() || "Email support request").slice(0, 160);
    const description = (parsed.text?.trim() || "The email contained no readable plain-text body.").slice(0, 6000);
    const name = (sender?.name?.trim() || email).slice(0, 120);
    const account = process.env.AUTO_REPLY_SMTP_USER!.toLowerCase();
    const key = { account, mailbox, uidValidity, uid };
    const existing = await this.db.inboundEmail.findUnique({ where: { account_mailbox_uidValidity_uid: key }, select: { id: true } });
    if (existing) return true;
    try {
      await this.db.$transaction(async tx => {
        const customer = await tx.customer.upsert({
          where: { workspaceId_email: { workspaceId, email } },
          create: { workspaceId, name, email }, update: {}, select: { id: true },
        });
        const ticket = await tx.ticket.create({ data: {
          workspaceId, customerId: customer.id, subject, description,
          category: "GENERAL", priority: "MEDIUM",
          analyses: { create: { promptVersion: analysisPromptVersion } },
          automation: { create: {} },
        }, select: { id: true } });
        await tx.inboundEmail.create({ data: {
          ...key, workspaceId, ticketId: ticket.id, messageId: parsed.messageId?.slice(0, 500),
        } });
        await tx.auditEvent.create({ data: { workspaceId, recordId: ticket.id, action: "EMAIL_INGESTED",
          actorId: "00000000-0000-0000-0000-000000000000", actorName: "Gmail intake" } });
      });
      return true;
    } catch (failure) {
      if (failure instanceof Prisma.PrismaClientKnownRequestError && failure.code === "P2002") {
        const duplicate = await this.db.inboundEmail.findUnique({
          where: { account_mailbox_uidValidity_uid: key }, select: { id: true },
        });
        if (duplicate) return true;
      }
      throw failure;
    }
  }

  private async poll() {
    if (this.working) return;
    this.working = true;
    let client: ImapFlow | undefined;
    try {
      const user = process.env.AUTO_REPLY_SMTP_USER;
      const pass = process.env.AUTO_REPLY_SMTP_PASSWORD;
      if (!user || !pass) throw new Error("Gmail intake credentials are not configured.");
      const workspaceId = await this.targetWorkspace();
      client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true,
        auth: { user, pass }, logger: false, greetingTimeout: 10_000, socketTimeout: 15_000 });
      await client.connect();
      const labels = await client.list();
      if (!labels.some(item => item.path === mailbox)) await client.mailboxCreate(mailbox);
      if (!labels.some(item => item.path === processedLabel)) await client.mailboxCreate([mailbox, "Processed"]);
      const lock = await client.getMailboxLock(mailbox);
      try {
        if (!client.mailbox) throw new Error("SupportFlow Gmail label could not be opened.");
        const uidValidity = client.mailbox.uidValidity.toString();
        const unread = await client.search({ seen: false }, { uid: true });
        for (const uid of (unread || []).slice(0, 20)) {
          const header = await client.fetchOne(uid, { size: true }, { uid: true });
          if (!header || !header.size || header.size > maxMessageBytes) continue;
          const message = await client.fetchOne(uid, { source: true }, { uid: true });
          if (!message || !message.source) continue;
          const created = await this.createTicket(workspaceId, uidValidity, uid, message.source);
          if (!created) continue;
          await client.messageFlagsAdd(uid, [processedLabel], { uid: true, useLabels: true });
          await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
        }
      } finally { lock.release(); }
    } catch (failure) {
      this.logger.warn(`Gmail intake poll failed (${failure instanceof Error ? failure.name : "unknown error"}).`);
    } finally {
      if (client) await client.logout().catch(() => {});
      this.working = false;
    }
  }
}
