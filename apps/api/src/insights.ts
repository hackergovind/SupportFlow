import { BadRequestException, Controller, ForbiddenException, Get, Inject, Injectable, Param, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { Database } from "./database.js";
import { Prisma, type Category } from "./generated/prisma/client.js";
import { SessionGuard, Sessions } from "./sessions.js";
import { Tickets } from "./tickets.js";
import { Workspaces, workspaceRecordId, type StaffSession } from "./workspaces.js";

const activeStatuses = ["OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER"] as const;

@Injectable()
export class Insights {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Workspaces) private readonly workspaces: Workspaces,
    @Inject(Tickets) private readonly tickets: Tickets,
  ) {}

  async similar(session: StaffSession, id: string) {
    const ticket = await this.tickets.scopedTicket(session, id);
    const content = ticket.subject + " " + ticket.description;
    return this.db.$queryRaw<{ id: string; subject: string }[]>`
      WITH terms AS (
        SELECT to_tsquery('simple', COALESCE(string_agg(quote_literal(lexeme), ' | '), '')) AS query
        FROM unnest(tsvector_to_array(to_tsvector('english', ${content}))) AS lexeme
      )
      SELECT t."id", t."subject"
      FROM "Ticket" t CROSS JOIN terms
      WHERE t."workspaceId" = ${ticket.workspaceId}::uuid AND t."id" <> ${ticket.id}::uuid
        AND to_tsvector('english', t."subject" || ' ' || t."description") @@ terms.query
      ORDER BY ts_rank(to_tsvector('english', t."subject" || ' ' || t."description"), terms.query) DESC,
        t."createdAt" DESC, t."id" ASC
      LIMIT 5
    `;
  }

  async dashboard(session: StaffSession) {
    const { id: workspaceId } = await this.workspaces.current(session);
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29));
    const active = { workspaceId, status: { in: [...activeStatuses] } };
    const [total, open, urgentOrHigh, groups, people, trend] = await this.db.$transaction([
      this.db.ticket.count({ where: { workspaceId } }),
      this.db.ticket.count({ where: active }),
      this.db.ticket.count({ where: { ...active, priority: { in: ["HIGH", "URGENT"] } } }),
      this.db.$queryRaw<{ assigneeId: string | null; count: number }[]>`
        SELECT "assigneeId", COUNT(*)::int AS count FROM "Ticket"
        WHERE "workspaceId" = ${workspaceId}::uuid AND "status"::text IN (${Prisma.join(activeStatuses)})
        GROUP BY "assigneeId"
      `,
      this.db.membership.findMany({ where: { workspaceId }, select: { user: { select: { id: true, displayName: true } } } }),
      this.db.$queryRaw<{ day: string; category: Category; count: number }[]>`
        SELECT to_char("createdAt", 'YYYY-MM-DD') AS day, "category", COUNT(*)::int AS count
        FROM "Ticket" WHERE "workspaceId" = ${workspaceId}::uuid AND "createdAt" >= ${start} AND "createdAt" <= ${now}
        GROUP BY day, "category" ORDER BY day DESC, "category"
      `,
    ], { isolationLevel: "RepeatableRead" });
    const names = new Map(people.map(member => [member.user.id, member.user.displayName]));
    const workload = groups.map(group => ({
      assigneeId: group.assigneeId,
      name: group.assigneeId ? names.get(group.assigneeId) ?? "Former member" : "Unassigned",
      count: group.count,
    })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { total, open, urgentOrHigh, workload, trend, from: start.toISOString().slice(0, 10), through: now.toISOString().slice(0, 10) };
  }

  async audit(session: StaffSession, after?: string) {
    const workspace = await this.workspaces.current(session);
    if (workspace.role !== "OWNER") throw new ForbiddenException("Only the Workspace Owner can view Audit history.");
    const cursor = after ? await this.db.auditEvent.findFirst({
      where: { id: after, workspaceId: workspace.id }, select: { id: true },
    }) : null;
    if (after && !cursor) throw new BadRequestException("This Audit history page is no longer available.");
    const items = await this.db.auditEvent.findMany({
      where: { workspaceId: workspace.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 101,
      select: { id: true, actorName: true, action: true, recordId: true, detail: true, createdAt: true },
      ...(cursor ? { cursor, skip: 1 } : {}),
    });
    const page = items.slice(0, 100);
    return { items: page, next: items.length > page.length ? page[page.length - 1].id : null };
  }
}

@Controller()
@UseGuards(SessionGuard)
export class InsightsController {
  constructor(@Inject(Insights) private readonly insights: Insights, @Inject(Sessions) private readonly sessions: Sessions) {}

  @Get("tickets/:id/similar")
  async similar(@Req() request: Request, @Param("id") id: string) {
    return this.insights.similar(await this.sessions.require(request), workspaceRecordId(id));
  }

  @Get("dashboard")
  async dashboard(@Req() request: Request) {
    return this.insights.dashboard(await this.sessions.require(request));
  }

  @Get("audit")
  async audit(@Req() request: Request, @Query("after") after: unknown) {
    return this.insights.audit(await this.sessions.require(request), after ? workspaceRecordId(after) : undefined);
  }
}
