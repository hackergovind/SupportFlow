import {
  BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable,
  NotFoundException, Param, Patch, Post, Query, Req, UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { analysisPromptVersion } from "./ai-provider.js";
import { recordActivity } from "./audit.js";
import { Database } from "./database.js";
import { Category, MessageVisibility, Priority, TicketStatus, type Prisma } from "./generated/prisma/client.js";
import { limitRoute } from "./rate-limit.js";
import { SessionGuard, Sessions } from "./sessions.js";
import { Workspaces, workspaceRecordId, type StaffSession } from "./workspaces.js";

const transitions: Record<TicketStatus, readonly TicketStatus[]> = {
  OPEN: ["IN_PROGRESS", "WAITING_ON_CUSTOMER"],
  IN_PROGRESS: ["WAITING_ON_CUSTOMER", "RESOLVED"],
  WAITING_ON_CUSTOMER: ["IN_PROGRESS", "RESOLVED"],
  RESOLVED: ["CLOSED", "OPEN"],
  CLOSED: ["OPEN"],
};

export function textField(value: unknown, label: string, limit: number) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > limit) throw new BadRequestException(`${label} must have between 1 and ${limit} characters.`);
  return text;
}

export function pickValue<T extends string>(values: Record<string, T>, value: unknown, label: string): T {
  if (typeof value !== "string" || !Object.hasOwn(values, value)) throw new BadRequestException(`Choose a valid ${label}.`);
  return values[value];
}

const rowFields = {
  id: true, subject: true, status: true, category: true, priority: true, assigneeId: true,
  createdAt: true, customer: { select: { id: true, name: true, email: true } },
} as const;
type TicketInput = { subject: string; description: string; category: Category; priority: Priority };
type NewTicket = TicketInput & { customerEmail?: string } & ({ customerId: string } | { customerName: string });

function customerEmail(value: unknown) {
  if (value === undefined || value === "") return undefined;
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException("Enter a valid Customer email.");
  return email;
}

function ticketFields(body: Record<string, unknown>) {
  return {
    subject: body.subject === undefined ? undefined : textField(body.subject, "Subject", 160),
    description: body.description === undefined ? undefined : textField(body.description, "Description", 6000),
    category: body.category === undefined ? undefined : pickValue(Category, body.category, "category"),
    priority: body.priority === undefined ? undefined : pickValue(Priority, body.priority, "priority"),
  };
}

function newTicket(body: Record<string, unknown>): NewTicket {
  const { subject, description, category, priority } = ticketFields(body);
  if (!subject || !description) throw new BadRequestException("Subject and description are required.");
  return {
    subject, description, category: category ?? "GENERAL", priority: priority ?? "MEDIUM",
    customerEmail: customerEmail(body.customerEmail),
    ...(body.customerId
      ? { customerId: workspaceRecordId(body.customerId) }
      : { customerName: textField(body.customerName, "Customer name", 120) }),
  };
}

@Injectable()
export class Tickets {
  constructor(@Inject(Database) readonly db: Database, @Inject(Workspaces) readonly workspaces: Workspaces) {}

  async create(session: StaffSession, input: NewTicket) {
    const { id: workspaceId } = await this.workspaces.current(session);
    const { subject, description, category, priority, customerEmail: email } = input;
    return this.db.$transaction(async tx => {
      let customer = "customerId" in input
        ? await tx.customer.findUnique({ where: { workspaceId_id: { workspaceId, id: input.customerId } } })
        : await tx.customer.create({ data: { workspaceId, name: input.customerName, email } });
      if (!customer) throw new NotFoundException("Customer not found in this Workspace.");
      if ("customerId" in input && email && email !== customer.email) {
        customer = await tx.customer.update({ where: { workspaceId_id: { workspaceId, id: customer.id } }, data: { email } });
      }
      return tx.ticket.create({
        data: {
          workspaceId, customerId: customer.id, subject, description, category, priority,
          analyses: { create: { promptVersion: analysisPromptVersion } },
          automation: { create: {} },
        },
        select: rowFields,
      });
    });
  }

  async list(session: StaffSession, query: Record<string, unknown>) {
    const { id: workspaceId } = await this.workspaces.current(session);
    const text = typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
    const status = query.status ? pickValue(TicketStatus, query.status, "status") : undefined;
    const priority = query.priority ? pickValue(Priority, query.priority, "priority") : undefined;
    const category = query.category ? pickValue(Category, query.category, "category") : undefined;
    const assigneeId = query.assignee === "unassigned" ? null : query.assignee ? workspaceRecordId(query.assignee) : undefined;
    const cursor = query.after ? await this.db.ticket.findUnique({
      where: { workspaceId_id: { workspaceId, id: workspaceRecordId(query.after) } }, select: { id: true },
    }) : null;
    if (query.after && !cursor) throw new BadRequestException("This Ticket page is no longer available.");
    const items = await this.db.ticket.findMany({
      where: {
        workspaceId, status, priority, category, assigneeId,
        OR: text ? [
          { subject: { contains: text, mode: "insensitive" } },
          { description: { contains: text, mode: "insensitive" } },
          { customer: { name: { contains: text, mode: "insensitive" } } },
        ] : undefined,
      },
      select: rowFields, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 101,
      ...(cursor ? { cursor, skip: 1 } : {}),
    });
    const page = items.slice(0, 100);
    return { items: page, next: items.length > page.length ? page[page.length - 1].id : null };
  }

  async scopedTicket(session: StaffSession, id: string) {
    const { id: workspaceId } = await this.workspaces.current(session);
    const key = { workspaceId, id };
    const ticket = await this.db.ticket.findUnique({
      where: { workspaceId_id: key }, select: { ...rowFields, description: true, workspaceId: true },
    });
    if (!ticket) throw new NotFoundException("Ticket not found.");
    return ticket;
  }

  async detail(session: StaffSession, id: string) {
    const ticket = await this.scopedTicket(session, id);
    const { workspaceId } = ticket;
    const [messages, activity] = await Promise.all([
      this.db.message.findMany({ where: { workspaceId, ticketId: id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
      this.db.auditEvent.findMany({
        where: { workspaceId, recordId: id, action: { in: ["STATUS_CHANGED", "ASSIGNMENT_CHANGED", "REPLY_RECORDED", "REPLY_SENT", "AI_CLASSIFIED", "EMAIL_INGESTED"] } },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: { id: true, actorName: true, action: true, detail: true, createdAt: true },
      }),
    ]);
    return { ...ticket, messages, activity, nextStatuses: transitions[ticket.status] };
  }

  async update(session: StaffSession, id: string, data: Partial<TicketInput>) {
    const ticket = await this.scopedTicket(session, id);
    return this.db.ticket.update({
      where: { workspaceId_id: { workspaceId: ticket.workspaceId, id } },
      data, select: rowFields,
    });
  }

  async transition(session: StaffSession, id: string, status: TicketStatus) {
    const ticket = await this.scopedTicket(session, id);
    if (!transitions[ticket.status].includes(status)) throw new ConflictException("This Ticket cannot move to that status.");
    await this.db.$transaction(async tx => {
      const changed = await tx.ticket.updateMany({
        where: { id, workspaceId: ticket.workspaceId, status: ticket.status }, data: { status },
      });
      if (!changed.count) throw new ConflictException("The Ticket status changed. Reload the Ticket.");
      await recordActivity(tx, session, ticket.workspaceId, "STATUS_CHANGED", id, status);
    });
  }

  async assign(session: StaffSession, id: string, assigneeId: string | null) {
    const ticket = await this.scopedTicket(session, id);
    if (ticket.assigneeId === assigneeId) return;
    await this.db.$transaction(async tx => {
      const workspaceId = ticket.workspaceId;
      const assignee = assigneeId ? await tx.membership.findUnique({
        where: { userId_workspaceId: { userId: assigneeId, workspaceId } },
        select: { user: { select: { displayName: true } } },
      }) : null;
      if (assigneeId && !assignee) throw new NotFoundException("Choose a member of this Workspace.");
      const changed = await tx.ticket.updateMany({
        where: { id, workspaceId, assigneeId: ticket.assigneeId }, data: { assigneeId },
      });
      if (!changed.count) throw new ConflictException("The Assignment changed. Reload the Ticket.");
      await recordActivity(tx, session, workspaceId, "ASSIGNMENT_CHANGED", id, assignee?.user.displayName ?? "Unassigned");
      if (assigneeId) await tx.notification.create({
        data: { workspaceId, userId: assigneeId, ticketId: id, ticketName: ticket.subject },
      });
    }, { isolationLevel: "Serializable" });
  }

  async message(session: StaffSession, id: string, visibility: MessageVisibility, body: string) {
    const ticket = await this.scopedTicket(session, id);
    return this.db.$transaction(tx => this.recordMessage(tx, session, ticket.workspaceId, id, visibility, body));
  }

  async recordMessage(tx: Prisma.TransactionClient, session: StaffSession, workspaceId: string, id: string, visibility: MessageVisibility, body: string) {
    const message = await tx.message.create({
      data: { workspaceId, ticketId: id, authorName: session.user.displayName, body, visibility },
    });
    if (visibility === "REPLY") await recordActivity(tx, session, workspaceId, "REPLY_RECORDED", id);
    return message;
  }
}

@Controller("tickets")
@UseGuards(SessionGuard)
export class TicketsController {
  constructor(@Inject(Tickets) private readonly tickets: Tickets, @Inject(Sessions) private readonly sessions: Sessions) {}

  @Get()
  async list(@Req() request: Request, @Query() query: Record<string, unknown>) {
    return this.tickets.list(await this.sessions.require(request), query);
  }

  @Post()
  async create(@Req() request: Request, @Body() body: Record<string, unknown> | undefined) {
    const session = await this.sessions.require(request);
    limitRoute("ticket-create:" + session.userId, 60);
    return this.tickets.create(session, newTicket(body ?? {}));
  }

  @Get(":id")
  async detail(@Req() request: Request, @Param("id") id: string) {
    return this.tickets.detail(await this.sessions.require(request), workspaceRecordId(id));
  }

  @Patch(":id")
  async update(@Req() request: Request, @Param("id") id: string, @Body() body: Record<string, unknown> | undefined) {
    return this.tickets.update(await this.sessions.require(request), workspaceRecordId(id), ticketFields(body ?? {}));
  }

  @Post(":id/status")
  @HttpCode(204)
  async transition(@Req() request: Request, @Param("id") id: string, @Body() body: { status?: unknown } | undefined) {
    await this.tickets.transition(await this.sessions.require(request), workspaceRecordId(id), pickValue(TicketStatus, body?.status, "status"));
  }

  @Post(":id/assignment")
  @HttpCode(204)
  async assign(@Req() request: Request, @Param("id") id: string, @Body() body: { assigneeId?: unknown } | undefined) {
    await this.tickets.assign(await this.sessions.require(request), workspaceRecordId(id), body?.assigneeId === null ? null : workspaceRecordId(body?.assigneeId));
  }

  @Post(":id/messages")
  async addMessage(@Req() request: Request, @Param("id") id: string, @Body() body: { visibility?: unknown; body?: unknown } | undefined) {
    return this.tickets.message(await this.sessions.require(request), workspaceRecordId(id),
      pickValue(MessageVisibility, body?.visibility, "message visibility"), textField(body?.body, "Message", 6000));
  }
}

@Controller("workspace-data")
@UseGuards(SessionGuard)
export class WorkspaceDataController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Workspaces) private readonly workspaces: Workspaces,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  @Get("customers")
  async customers(@Req() request: Request) {
    const { id: workspaceId } = await this.workspaces.current(await this.sessions.require(request));
    return this.db.customer.findMany({ where: { workspaceId }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } });
  }

  @Get("assignees")
  async assignees(@Req() request: Request) {
    const { id: workspaceId } = await this.workspaces.current(await this.sessions.require(request));
    const members = await this.db.membership.findMany({
      where: { workspaceId }, select: { user: { select: { id: true, displayName: true } } },
      orderBy: [{ user: { displayName: "asc" } }, { userId: "asc" }],
    });
    return members.map(member => member.user);
  }

  @Get("notifications")
  async notifications(@Req() request: Request) {
    const session = await this.sessions.require(request);
    const { id: workspaceId } = await this.workspaces.current(session);
    return this.db.notification.findMany({
      where: { workspaceId, userId: session.userId, readAt: null }, orderBy: { createdAt: "desc" }, take: 30,
    });
  }

  @Post("notifications/:id/read")
  @HttpCode(204)
  async read(@Req() request: Request, @Param("id") id: string) {
    const session = await this.sessions.require(request);
    const { id: workspaceId } = await this.workspaces.current(session);
    await this.db.notification.updateMany({
      where: { workspaceId, userId: session.userId, id: workspaceRecordId(id), readAt: null },
      data: { readAt: new Date() },
    });
  }
}
