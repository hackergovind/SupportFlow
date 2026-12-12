import {
  BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject,
  Injectable, NotFoundException, Post, Req,
} from "@nestjs/common";
import type { Request } from "express";
import { Database } from "./database.js";
import { requireSameOrigin, Sessions } from "./sessions.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type StaffSession = Awaited<ReturnType<Sessions["require"]>>;

export function workspaceName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 80) throw new BadRequestException("Enter a Workspace name between 1 and 80 characters.");
  return name;
}

export function workspaceRecordId(value: unknown) {
  if (typeof value !== "string" || !uuid.test(value)) throw new BadRequestException("Choose a valid record.");
  return value;
}

@Injectable()
export class Workspaces {
  constructor(@Inject(Database) private readonly db: Database) {}

  async access(userId: string, workspaceId: string) {
    const membership = await this.db.membership.findUnique({
      where: { userId_workspaceId: { userId, workspaceId } },
      select: { role: true, workspace: { select: { id: true, name: true } } },
    });
    if (!membership) throw new ForbiddenException("You do not have access to this Workspace.");
    return { ...membership.workspace, role: membership.role };
  }

  current(session: StaffSession) {
    if (!session.activeWorkspaceId) throw new NotFoundException("Choose a Workspace first.");
    return this.access(session.userId, session.activeWorkspaceId);
  }

  async list(userId: string) {
    const memberships = await this.db.membership.findMany({
      where: { userId },
      select: { role: true, workspace: { select: { id: true, name: true } } },
      orderBy: [{ workspace: { name: "asc" } }, { workspaceId: "asc" }],
    });
    return memberships.map(({ role, workspace }) => ({ ...workspace, role }));
  }

  create(session: StaffSession, name: string) {
    return this.db.$transaction(async tx => {
      const workspace = await tx.workspace.create({
        data: { name, memberships: { create: { userId: session.userId, role: "OWNER" } } },
        select: { id: true, name: true },
      });
      await tx.session.update({
        where: { id: session.id, expiresAt: { gt: new Date() } },
        data: { activeWorkspaceId: workspace.id },
      });
      return { ...workspace, role: "OWNER" as const };
    });
  }

  async select(session: StaffSession, workspaceId: string) {
    const workspace = await this.access(session.userId, workspaceId);
    await this.db.session.update({
      where: { id: session.id, expiresAt: { gt: new Date() } },
      data: { activeWorkspaceId: workspace.id },
    });
    return workspace;
  }
}

@Controller("workspaces")
export class WorkspacesController {
  constructor(
    @Inject(Workspaces) private readonly workspaces: Workspaces,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  @Get()
  async list(@Req() request: Request) {
    return this.workspaces.list((await this.sessions.require(request)).userId);
  }

  @Get("current")
  async current(@Req() request: Request) {
    return this.workspaces.current(await this.sessions.require(request));
  }

  @Post()
  async create(@Req() request: Request, @Body() body: { name?: unknown } | undefined) {
    requireSameOrigin(request);
    const session = await this.sessions.require(request);
    return this.workspaces.create(session, workspaceName(body?.name));
  }

  @Post("current")
  @HttpCode(200)
  async select(@Req() request: Request, @Body() body: { id?: unknown } | undefined) {
    requireSameOrigin(request);
    const session = await this.sessions.require(request);
    return this.workspaces.select(session, workspaceRecordId(body?.id));
  }
}
