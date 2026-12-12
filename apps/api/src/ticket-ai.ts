import { randomUUID } from "node:crypto";
import {
  Body, ConflictException, Controller, Get, HttpCode, HttpException, Inject, Injectable, Logger,
  NotFoundException, Param, Post, Req, ServiceUnavailableException, UseGuards, type OnModuleDestroy, type OnModuleInit,
} from "@nestjs/common";
import type { Request } from "express";
import { analysisPromptVersion, AiProvider } from "./ai-provider.js";
import { Database } from "./database.js";
import { GeminiDecisions } from "./gemini-decisions.js";
import { Prisma } from "./generated/prisma/client.js";
import { limitRoute } from "./rate-limit.js";
import { SessionGuard, Sessions } from "./sessions.js";
import { textField, Tickets } from "./tickets.js";
import { workspaceRecordId, type StaffSession } from "./workspaces.js";

const maxAttemptsPerTicket = 3;
const analysisFields = {
  id: true, status: true, provider: true, model: true, promptVersion: true, result: true, failure: true, createdAt: true, completedAt: true,
} as const;
function canRetryAnalysis(attempts: { status: string }[]) {
  return attempts.length < maxAttemptsPerTicket && ["FAILED", "COMPLETED"].includes(attempts[0]?.status ?? "");
}

@Injectable()
export class TicketAi implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TicketAi.name);
  private timer?: NodeJS.Timeout;
  private working = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Tickets) private readonly tickets: Tickets,
    @Inject(AiProvider) private readonly provider: AiProvider,
    @Inject(GeminiDecisions) private readonly gemini: GeminiDecisions,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.runNext(), 750);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async reserve(workspaceId: string) {
    const configuredLimit = Number(process.env.AI_DAILY_WORKSPACE_LIMIT ?? 200);
    const limit = Number.isSafeInteger(configuredLimit) && configuredLimit > 0 ? configuredLimit : 200;
    const day = new Date().toISOString().slice(0, 10);
    const count = await this.db.$queryRaw<{ requests: number }[]>`
      INSERT INTO "AiUsage" ("workspaceId", "day", "requests") VALUES (${workspaceId}::uuid, ${day}::date, 1)
      ON CONFLICT ("workspaceId", "day") DO UPDATE SET "requests" = "AiUsage"."requests" + 1
      WHERE "AiUsage"."requests" < ${limit}
      RETURNING "requests"
    `;
    if (!count.length) throw new HttpException("The Workspace has reached its daily AI limit.", 429);
  }

  private async runNext() {
    if (this.working) return;
    this.working = true;
    try {
      const eligible = {
        OR: [{ status: "PENDING" as const }, { status: "RUNNING" as const, leaseUntil: { lt: new Date() } }],
      };
      const analysis = await this.db.analysis.findFirst({
        where: eligible, orderBy: { createdAt: "asc" },
        include: { ticket: { select: { subject: true, description: true } } },
      });
      if (!analysis) return;
      const leaseKey = randomUUID();
      const fixture = process.env.NODE_ENV === "test" && !this.gemini.configured;
      const claimed = await this.db.analysis.updateMany({
        where: { id: analysis.id, ...eligible },
        data: { status: "RUNNING", leaseKey, leaseUntil: new Date(Date.now() + 120_000),
          provider: fixture ? this.provider.name : this.gemini.name,
          model: fixture ? this.provider.model : this.gemini.model },
      });
      if (!claimed.count) return;
      const where = { id: analysis.id, leaseKey };
      try {
        await this.reserve(analysis.workspaceId);
        const result = fixture ? await this.provider.analyze(analysis.ticket) : await this.gemini.analyze(analysis.ticket);
        await this.db.analysis.updateMany({
          where, data: { status: "COMPLETED", result, completedAt: new Date(), leaseKey: null, leaseUntil: null },
        });
      } catch (failure) {
        const reason = failure instanceof HttpException ? failure.message : "The provider returned an invalid analysis or was unavailable.";
        await this.db.analysis.updateMany({
          where, data: { status: "FAILED", failure: reason, completedAt: new Date(), leaseKey: null, leaseUntil: null },
        });
      }
    } catch (failure) {
      this.logger.warn(`Analysis worker could not complete its poll (${failure instanceof Error ? failure.name : "unknown error"}).`);
    } finally {
      this.working = false;
    }
  }

  async analysis(session: StaffSession, id: string) {
    const ticket = await this.tickets.scopedTicket(session, id);
    const where = { workspaceId: ticket.workspaceId, ticketId: id };
    const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }];
    const [attempts, latestSuccess, draft, automation] = await Promise.all([
      this.db.analysis.findMany({ where, orderBy, take: maxAttemptsPerTicket, select: analysisFields }),
      this.db.analysis.findFirst({ where: { ...where, status: "COMPLETED" }, orderBy, select: analysisFields }),
      this.db.replyDraft.findFirst({ where: { ...where, status: "DRAFT" }, orderBy, select: { id: true, body: true } }),
      this.db.ticketAutomation.findUnique({ where: { workspaceId_ticketId: where },
        select: { state: true, failure: true, attempts: true, updatedAt: true } }),
    ]);
    const latest = attempts[0] ?? null;
    return { latest, latestSuccess, draft, automation, attempts, canRetry: canRetryAnalysis(attempts) };
  }

  async retry(session: StaffSession, id: string) {
    const ticket = await this.tickets.scopedTicket(session, id);
    try {
      await this.db.$transaction(async tx => {
        const where = { workspaceId: ticket.workspaceId, ticketId: id };
        const attempts = await tx.analysis.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: maxAttemptsPerTicket });
        if (!canRetryAnalysis(attempts)) {
          throw new ConflictException("Analysis can run again after the current attempt finishes, while attempts remain.");
        }
        await tx.analysis.create({ data: { ...where, promptVersion: analysisPromptVersion } });
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") throw new ConflictException("The analysis changed. Reload and try again.");
      throw error;
    }
  }

  async draft(session: StaffSession, id: string) {
    const ticket = await this.tickets.scopedTicket(session, id);
    const scope = { workspaceId: ticket.workspaceId, ticketId: id };
    if (!this.provider.configured) throw new ServiceUnavailableException("Reply generation is not configured.");
    await this.reserve(ticket.workspaceId);
    const approvedReplies = await this.db.message.findMany({
      where: { ...scope, visibility: "REPLY" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 8, select: { body: true },
    });
    let body: string;
    try {
      body = await this.provider.draft({
        subject: ticket.subject, description: ticket.description,
        replies: approvedReplies.reverse().map(reply => reply.body.slice(0, 750)),
      }, ticket.category);
    } catch {
      throw new ServiceUnavailableException("A reply draft could not be generated. You can still record a reply manually.");
    }
    return this.db.replyDraft.create({ data: { ...scope, body }, select: { id: true, body: true } });
  }

  async approve(session: StaffSession, ticketId: string, draftId: string, body: string) {
    const ticket = await this.tickets.scopedTicket(session, ticketId);
    return this.db.$transaction(async tx => {
      const where = { id: draftId, workspaceId: ticket.workspaceId, ticketId };
      const claimed = await tx.replyDraft.updateMany({ where: { ...where, status: "DRAFT" }, data: { status: "APPROVED" } });
      if (!claimed.count) {
        const previous = await tx.replyDraft.findFirst({ where, select: { status: true, messageId: true } });
        if (previous?.status === "APPROVED" && previous.messageId) return { id: previous.messageId };
        throw new NotFoundException("This reply draft is no longer available.");
      }
      const { id } = await this.tickets.recordMessage(tx, session, ticket.workspaceId, ticketId, "REPLY", body);
      await tx.replyDraft.update({ where, data: { messageId: id } });
      return { id };
    });
  }

  async discard(session: StaffSession, ticketId: string, draftId: string) {
    const ticket = await this.tickets.scopedTicket(session, ticketId);
    const discarded = await this.db.replyDraft.updateMany({
      where: { id: draftId, workspaceId: ticket.workspaceId, ticketId, status: "DRAFT" }, data: { status: "DISCARDED" },
    });
    if (!discarded.count) throw new NotFoundException("This reply draft is no longer available.");
  }
}

@Controller("tickets/:id")
@UseGuards(SessionGuard)
export class TicketAiController {
  constructor(@Inject(TicketAi) private readonly ai: TicketAi, @Inject(Sessions) private readonly sessions: Sessions) {}

  @Get("analysis")
  async analysis(@Req() request: Request, @Param("id") id: string) {
    return this.ai.analysis(await this.sessions.require(request), workspaceRecordId(id));
  }

  @Post("analysis/retry")
  @HttpCode(204)
  async retry(@Req() request: Request, @Param("id") id: string) {
    const session = await this.sessions.require(request);
    limitRoute("ai:" + session.userId, 30);
    await this.ai.retry(session, workspaceRecordId(id));
  }

  @Post("drafts")
  async draft(@Req() request: Request, @Param("id") id: string) {
    const session = await this.sessions.require(request);
    limitRoute("ai:" + session.userId, 30);
    return this.ai.draft(session, workspaceRecordId(id));
  }

  @Post("drafts/:draftId/approve")
  @HttpCode(200)
  async approve(@Req() request: Request, @Param("id") id: string, @Param("draftId") draftId: string, @Body() body: { body?: unknown } | undefined) {
    return this.ai.approve(await this.sessions.require(request), workspaceRecordId(id), workspaceRecordId(draftId), textField(body?.body, "Reply", 6000));
  }

  @Post("drafts/:draftId/discard")
  @HttpCode(204)
  async discard(@Req() request: Request, @Param("id") id: string, @Param("draftId") draftId: string) {
    await this.ai.discard(await this.sessions.require(request), workspaceRecordId(id), workspaceRecordId(draftId));
  }
}
