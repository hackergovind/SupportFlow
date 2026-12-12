import { randomUUID } from "node:crypto";
import { ConflictException, Controller, Get, HttpCode, Inject, Injectable, Logger, Param, Post, Req, UseGuards, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import type { Request } from "express";
import nodemailer from "nodemailer";
import { AiProvider } from "./ai-provider.js";
import { Database } from "./database.js";
import { Category, Priority, type Prisma } from "./generated/prisma/client.js";
import { SessionGuard, Sessions } from "./sessions.js";
import { TicketAi } from "./ticket-ai.js";
import { Tickets } from "./tickets.js";
import { workspaceRecordId } from "./workspaces.js";

const activeStatuses = ["OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER"] as const;
type Decision = { category: Category; priority: Priority; categoryConfidence: number; priorityConfidence: number; autoResolvable: boolean };

function decision(value: Prisma.JsonValue | null): Decision {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Analysis has no valid decision.");
  const row = value as Record<string, unknown>;
  if (typeof row.category !== "string" || !Object.hasOwn(Category, row.category) ||
      typeof row.priority !== "string" || !Object.hasOwn(Priority, row.priority)) throw new Error("Analysis has no valid decision.");
  return {
    category: row.category as Category, priority: row.priority as Priority,
    categoryConfidence: typeof row.categoryConfidence === "number" ? row.categoryConfidence : 0,
    priorityConfidence: typeof row.priorityConfidence === "number" ? row.priorityConfidence : 0,
    autoResolvable: row.autoResolvable === true,
  };
}

@Injectable()
export class AutoReplyEmail {
  get idempotent() {
    return Boolean(process.env.NODE_ENV === "test" && process.env.TEST_AUTO_REPLY_EMAIL_ENDPOINT) ||
      !Boolean(process.env.AUTO_REPLY_SMTP_USER && process.env.AUTO_REPLY_SMTP_PASSWORD);
  }
  get configured() {
    return Boolean((process.env.NODE_ENV === "test" && process.env.TEST_AUTO_REPLY_EMAIL_ENDPOINT) ||
      (process.env.AUTO_REPLY_SMTP_USER && process.env.AUTO_REPLY_SMTP_PASSWORD) ||
      ((process.env.AUTO_REPLY_EMAIL_API_KEY ?? process.env.INVITE_EMAIL_API_KEY) &&
      (process.env.AUTO_REPLY_EMAIL_FROM ?? process.env.INVITE_EMAIL_FROM)));
  }

  async send(id: string, to: string, subject: string, body: string) {
    if (!(process.env.NODE_ENV === "test" && process.env.TEST_AUTO_REPLY_EMAIL_ENDPOINT) &&
        process.env.AUTO_REPLY_SMTP_USER && process.env.AUTO_REPLY_SMTP_PASSWORD) {
      const transport = nodemailer.createTransport({
        host: "smtp.gmail.com", port: 465, secure: true,
        auth: { user: process.env.AUTO_REPLY_SMTP_USER, pass: process.env.AUTO_REPLY_SMTP_PASSWORD },
        connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 10_000,
      });
      try {
        await transport.sendMail({ from: process.env.AUTO_REPLY_EMAIL_FROM ?? process.env.AUTO_REPLY_SMTP_USER,
          to, subject: `Re: ${subject}`, text: body, messageId: `<supportflow-${id}@gmail.com>` });
      } finally { transport.close(); }
      return;
    }
    const key = process.env.AUTO_REPLY_EMAIL_API_KEY ?? process.env.INVITE_EMAIL_API_KEY;
    const from = process.env.AUTO_REPLY_EMAIL_FROM ?? process.env.INVITE_EMAIL_FROM;
    if (!key || !from) throw new Error("Customer email is not configured.");
    const endpoint = process.env.NODE_ENV === "test" && process.env.TEST_AUTO_REPLY_EMAIL_ENDPOINT
      ? process.env.TEST_AUTO_REPLY_EMAIL_ENDPOINT : "https://api.resend.com/emails";
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": id },
      body: JSON.stringify({ from, to: [to], subject: `Re: ${subject}`, text: body }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Customer email could not be delivered.");
  }
}

@Injectable()
export class TicketAutomation implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TicketAutomation.name);
  private timer?: NodeJS.Timeout;
  private working = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Tickets) private readonly tickets: Tickets,
    @Inject(TicketAi) private readonly ai: TicketAi,
    @Inject(AiProvider) private readonly provider: AiProvider,
    @Inject(AutoReplyEmail) private readonly email: AutoReplyEmail,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.runNext(), 1000);
    this.timer.unref();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private async audit(tx: Prisma.TransactionClient, workspaceId: string, ticketId: string, action: string, detail?: string) {
    await tx.auditEvent.create({ data: {
      workspaceId, recordId: ticketId, action, detail,
      actorId: "00000000-0000-0000-0000-000000000000", actorName: "SupportFlow AI",
    } });
  }

  private async assign(workspaceId: string, ticketId: string, subject: string, leaseKey: string | null, reason: string) {
    const members = await this.db.membership.findMany({ where: { workspaceId }, select: { userId: true, role: true } });
    if (!members.length) throw new Error("No active team member is available.");
    const loads = await this.db.ticket.groupBy({
      by: ["assigneeId"], where: { workspaceId, status: { in: [...activeStatuses] }, assigneeId: { not: null } },
      _count: { id: true },
    });
    const counts = new Map(loads.map(row => [row.assigneeId, row._count.id]));
    const agent = [...members].sort((a, b) =>
      (counts.get(a.userId) ?? 0) - (counts.get(b.userId) ?? 0) ||
      ({ AGENT: 0, ADMIN: 1, OWNER: 2 }[a.role] - { AGENT: 0, ADMIN: 1, OWNER: 2 }[b.role]) ||
      a.userId.localeCompare(b.userId))[0];
    await this.db.$transaction(async tx => {
      const automation = await tx.ticketAutomation.updateMany({
        where: { workspaceId, ticketId, leaseKey, state: leaseKey ? "PENDING" : "NEEDS_REVIEW" },
        data: { state: leaseKey ? "COMPLETED" : "NEEDS_REVIEW", leaseKey: null, leaseUntil: null,
          failure: leaseKey ? null : undefined },
      });
      if (!automation.count) return;
      const changed = await tx.ticket.updateMany({
        where: { workspaceId, id: ticketId, assigneeId: null, status: { in: [...activeStatuses] } },
        data: { assigneeId: agent.userId },
      });
      if (changed.count) {
        await tx.notification.create({ data: { workspaceId, userId: agent.userId, ticketId, ticketName: subject } });
        await this.audit(tx, workspaceId, ticketId, "ASSIGNMENT_CHANGED", `AI routed: ${reason}`);
      }
    });
  }

  private async fail(id: string, leaseKey: string, state: "PENDING" | "REPLY_READY", failure: unknown) {
    const row = await this.db.ticketAutomation.findUnique({ where: { id }, select: { attempts: true } });
    const attempts = (row?.attempts ?? 0) + 1;
    const terminal = attempts >= 3;
    await this.db.ticketAutomation.updateMany({
      where: { id, leaseKey, state },
      data: { attempts, state: terminal ? "NEEDS_REVIEW" : state,
        nextAttemptAt: new Date(Date.now() + Math.min(60_000, attempts * 10_000)),
        failure: failure instanceof Error ? failure.message.slice(0, 220) : "Automation failed.",
        leaseKey: null, leaseUntil: null },
    });
    if (terminal) {
      const automation = await this.db.ticketAutomation.findUnique({ where: { id },
        select: { workspaceId: true, ticketId: true, ticket: { select: { subject: true } } } });
      if (automation) await this.assign(automation.workspaceId, automation.ticketId,
        automation.ticket.subject, null, "automation needs review");
    }
  }

  private async runNext() {
    if (this.working) return;
    this.working = true;
    try {
      const now = new Date();
      const ready = await this.db.ticketAutomation.findFirst({
        where: { state: { in: ["PENDING", "REPLY_READY"] }, nextAttemptAt: { lte: now },
          OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
          ticket: { analyses: { some: { status: { in: ["COMPLETED", "FAILED"] } } } } },
        orderBy: { createdAt: "asc" },
        include: { ticket: { include: { customer: true,
          analyses: { where: { status: { in: ["COMPLETED", "FAILED"] } }, orderBy: { createdAt: "desc" }, take: 1 } } } },
      });
      if (!ready) return;
      const leaseKey = randomUUID();
      const claimed = await this.db.ticketAutomation.updateMany({
        where: { id: ready.id, state: ready.state, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
        data: { leaseKey, leaseUntil: new Date(Date.now() + 120_000) },
      });
      if (!claimed.count) return;
      try {
        if (ready.state === "PENDING") {
          if (ready.ticket.analyses[0]?.status === "FAILED") {
            await this.assign(ready.workspaceId, ready.ticketId, ready.ticket.subject, leaseKey, "classification failed");
            return;
          }
          const result = decision(ready.ticket.analyses[0]?.result ?? null);
          await this.db.$transaction(async tx => {
            await tx.ticket.update({ where: { workspaceId_id: { workspaceId: ready.workspaceId, id: ready.ticketId } },
              data: { category: result.category, priority: result.priority } });
            await this.audit(tx, ready.workspaceId, ready.ticketId, "AI_CLASSIFIED", `${result.category} · ${result.priority}`);
          });
          const autoClose = ["LOW", "MEDIUM"].includes(result.priority) && result.autoResolvable &&
            result.categoryConfidence >= 0.7 && result.priorityConfidence >= 0.7 &&
            Boolean(ready.ticket.customer.email) && this.email.configured && this.provider.configured;
          if (!autoClose) {
            await this.assign(ready.workspaceId, ready.ticketId, ready.ticket.subject, leaseKey,
              ["HIGH", "URGENT"].includes(result.priority) ? "high priority" : "human review required");
            return;
          }
          await this.ai.reserve(ready.workspaceId);
          const body = await this.provider.autoReply({ subject: ready.ticket.subject,
            description: ready.ticket.description });
          await this.db.ticketAutomation.updateMany({ where: { id: ready.id, leaseKey, state: "PENDING" },
            data: { state: "REPLY_READY", replyBody: body, failure: null, attempts: 0,
              leaseKey: null, leaseUntil: null } });
          return;
        }
        if (!ready.replyBody || !ready.ticket.customer.email || ready.ticket.status !== "OPEN") {
          await this.db.ticketAutomation.updateMany({ where: { id: ready.id, leaseKey },
            data: { state: "NEEDS_REVIEW", failure: "Ticket or customer email changed before delivery.", leaseKey: null, leaseUntil: null } });
          return;
        }
        if (!this.email.idempotent) {
          if (ready.deliveryStartedAt) {
            await this.db.ticketAutomation.updateMany({ where: { id: ready.id, leaseKey },
              data: { state: "NEEDS_REVIEW", failure: "Email delivery may have started. Check the mailbox before retrying.",
                leaseKey: null, leaseUntil: null } });
            await this.assign(ready.workspaceId, ready.ticketId, ready.ticket.subject, null, "delivery needs review");
            return;
          }
          const marked = await this.db.ticketAutomation.updateMany({
            where: { id: ready.id, leaseKey, state: "REPLY_READY", deliveryStartedAt: null },
            data: { deliveryStartedAt: new Date() },
          });
          if (!marked.count) return;
        }
        await this.email.send(ready.id, ready.ticket.customer.email, ready.ticket.subject, ready.replyBody);
        await this.db.$transaction(async tx => {
          const claimed = await tx.ticketAutomation.updateMany({ where: { id: ready.id, leaseKey, state: "REPLY_READY" },
            data: { state: "COMPLETED", failure: null, leaseKey: null, leaseUntil: null } });
          if (!claimed.count) return;
          await tx.message.create({ data: { workspaceId: ready.workspaceId, ticketId: ready.ticketId,
            authorName: "SupportFlow AI", visibility: "REPLY", body: ready.replyBody! } });
          await this.audit(tx, ready.workspaceId, ready.ticketId, "REPLY_SENT", ready.ticket.customer.email!);
          await tx.ticket.update({ where: { workspaceId_id: { workspaceId: ready.workspaceId, id: ready.ticketId } },
            data: { status: "CLOSED" } });
          await this.audit(tx, ready.workspaceId, ready.ticketId, "STATUS_CHANGED", "CLOSED");
        });
      } catch (failure) {
        if (ready.state === "REPLY_READY" && !this.email.idempotent) {
          await this.db.ticketAutomation.updateMany({ where: { id: ready.id, leaseKey },
            data: { state: "NEEDS_REVIEW", failure: "Email delivery may have started. Check the mailbox before retrying.",
              leaseKey: null, leaseUntil: null } });
          await this.assign(ready.workspaceId, ready.ticketId, ready.ticket.subject, null, "delivery needs review");
        } else {
          await this.fail(ready.id, leaseKey, ready.state === "PENDING" ? "PENDING" : "REPLY_READY", failure);
        }
      }
    } catch (failure) {
      this.logger.warn(`Automation poll failed (${failure instanceof Error ? failure.name : "unknown error"}).`);
    } finally { this.working = false; }
  }

  async status(request: Request, id: string) {
    const session = await this.sessions.require(request);
    const ticket = await this.tickets.scopedTicket(session, id);
    return this.db.ticketAutomation.findUnique({ where: { workspaceId_ticketId: { workspaceId: ticket.workspaceId, ticketId: id } },
      select: { state: true, failure: true, attempts: true, updatedAt: true } });
  }

  async retry(request: Request, id: string) {
    const session = await this.sessions.require(request);
    const ticket = await this.tickets.scopedTicket(session, id);
    if (ticket.status !== "OPEN" || ticket.assigneeId) {
      throw new ConflictException("Open and unassign the Ticket before retrying automation.");
    }
    const automation = await this.db.ticketAutomation.findUnique({
      where: { workspaceId_ticketId: { workspaceId: ticket.workspaceId, ticketId: id } },
      select: { deliveryStartedAt: true },
    });
    if (automation?.deliveryStartedAt) {
      throw new ConflictException("Email delivery may have started. Check the sender mailbox and handle this Ticket manually.");
    }
    await this.db.ticketAutomation.updateMany({ where: { workspaceId: ticket.workspaceId, ticketId: id, state: "NEEDS_REVIEW" },
      data: { state: "PENDING", attempts: 0, failure: null, nextAttemptAt: new Date() } });
  }
}

@Controller("tickets/:id/automation")
@UseGuards(SessionGuard)
export class TicketAutomationController {
  constructor(@Inject(TicketAutomation) private readonly automation: TicketAutomation) {}
  @Get()
  status(@Req() request: Request, @Param("id") id: string) { return this.automation.status(request, workspaceRecordId(id)); }
  @Post("retry")
  @HttpCode(204)
  retry(@Req() request: Request, @Param("id") id: string) { return this.automation.retry(request, workspaceRecordId(id)); }
}
