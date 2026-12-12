import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get,
  HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Req, ServiceUnavailableException, UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { recordActivity } from "./audit.js";
import { webOrigin } from "./config.js";
import { Database } from "./database.js";
import { Prisma } from "./generated/prisma/client.js";
import { digest, opaqueToken, SessionGuard, Sessions } from "./sessions.js";
import { Workspaces, workspaceName, workspaceRecordId, type StaffSession } from "./workspaces.js";

function requireManager(role: string) {
  if (role !== "OWNER" && role !== "ADMIN") throw new ForbiddenException("Workspace management requires an Owner or Admin.");
}

@Injectable()
export class InvitationEmail {
  async send(email: string, workspaceName: string, token: string, id: string) {
    const { INVITE_EMAIL_API_KEY, INVITE_EMAIL_FROM } = process.env;
    if (!INVITE_EMAIL_API_KEY || !INVITE_EMAIL_FROM) throw new ServiceUnavailableException("Email invitations are not configured.");
    const endpoint = process.env.NODE_ENV === "test" && process.env.TEST_EMAIL_ENDPOINT
      ? process.env.TEST_EMAIL_ENDPOINT : "https://api.resend.com/emails";
    const link = new URL("/", webOrigin);
    link.hash = new URLSearchParams({ invitation: token }).toString();
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${INVITE_EMAIL_API_KEY}`,
          "Content-Type": "application/json",
          "Idempotency-Key": id,
        },
        body: JSON.stringify({
          from: INVITE_EMAIL_FROM,
          to: [email],
          subject: "Your SupportFlow invitation",
          text: `You were invited to join ${workspaceName} in SupportFlow. Open this link to accept:\n\n${link.href}`,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (response.ok) return;
    } catch {
      // Return a generic failure without including provider secrets or the invitation link.
    }
    throw new ServiceUnavailableException("The invitation email could not be sent.");
  }
}

@Injectable()
export class Team {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Workspaces) private readonly workspaces: Workspaces,
    @Inject(InvitationEmail) private readonly email: InvitationEmail,
  ) {}

  async list(session: StaffSession) {
    const workspace = await this.workspaces.current(session);
    requireManager(workspace.role);
    return this.db.membership.findMany({
      where: { workspaceId: workspace.id },
      select: { userId: true, role: true, user: { select: { displayName: true, verifiedEmail: true } } },
      orderBy: [{ user: { displayName: "asc" } }, { userId: "asc" }],
    });
  }

  async invite(session: StaffSession, email: string) {
    const workspace = await this.workspaces.current(session);
    requireManager(workspace.role);
    const token = opaqueToken();
    const invitation = await this.db.invitation.create({
      data: { workspaceId: workspace.id, email, token: digest(token), expiresAt: new Date(Date.now() + 3 * 86_400_000) },
      select: { id: true },
    });
    try {
      await this.email.send(email, workspace.name, token, invitation.id);
    } catch (error) {
      await this.db.invitation.deleteMany({ where: { id: invitation.id, acceptedAt: null } });
      throw error;
    }
    return { email };
  }

  async accept(session: StaffSession, token: string) {
    return this.db.$transaction(async tx => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: session.userId }, select: { verifiedEmail: true } });
      const invitation = await tx.invitation.findUnique({
        where: { token: digest(token) },
        include: { workspace: { select: { id: true, name: true } } },
      });
      if (!invitation || invitation.expiresAt <= new Date()) throw new NotFoundException("This invitation has expired or is invalid.");
      if (user.verifiedEmail !== invitation.email) throw new ForbiddenException("Sign in using the verified email address that was invited.");
      const claim = await tx.invitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, expiresAt: { gt: new Date() } },
        data: { acceptedAt: new Date() },
      });
      const membershipKey = { userId: session.userId, workspaceId: invitation.workspaceId };
      let membership = await tx.membership.findUnique({ where: { userId_workspaceId: membershipKey } });
      if (!membership) {
        if (!claim.count) throw new NotFoundException("This invitation has already been used.");
        membership = await tx.membership.create({ data: { ...membershipKey, role: "AGENT" } });
        await recordActivity(tx, session, invitation.workspaceId, "INVITATION_ACCEPTED", session.userId);
      }
      await tx.session.update({
        where: { id: session.id, expiresAt: { gt: new Date() } },
        data: { activeWorkspaceId: invitation.workspaceId },
      });
      return { ...invitation.workspace, role: membership.role };
    });
  }

  private async change(
    session: StaffSession,
    operation: (tx: Prisma.TransactionClient, workspaceId: string, role: string) => Promise<unknown>,
  ) {
    const workspace = await this.workspaces.current(session);
    try {
      return await this.db.$transaction(async tx => {
        const membership = await tx.membership.findUnique({
          where: { userId_workspaceId: { userId: session.userId, workspaceId: workspace.id } },
        });
        if (!membership) throw new ForbiddenException("Workspace Membership is required.");
        requireManager(membership.role);
        return operation(tx, workspace.id, membership.role);
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        throw new ConflictException("Workspace membership changed. Reload and try again.");
      }
      throw error;
    }
  }

  rename(session: StaffSession, name: string) {
    return this.change(session, (tx, workspaceId) => tx.workspace.update({ where: { id: workspaceId }, data: { name } }));
  }

  updateMember(session: StaffSession, userId: string, role: "ADMIN" | "AGENT" | null) {
    return this.change(session, async (tx, workspaceId, actorRole) => {
      const where = { userId_workspaceId: { userId, workspaceId } };
      const member = await tx.membership.findUnique({ where });
      if (!member) throw new NotFoundException("This User is not a member of this Workspace.");
      if (member.role === "OWNER" || (actorRole === "ADMIN" && (member.role === "ADMIN" || role === "ADMIN"))) {
        throw new ForbiddenException("Only the Owner can change administrative access.");
      }
      if (role === member.role) return;
      if (role) await tx.membership.update({ where, data: { role } });
      else {
        await tx.membership.delete({ where });
        const unassigned = await tx.ticket.updateManyAndReturn({
          where: { workspaceId, assigneeId: userId }, data: { assigneeId: null }, select: { id: true },
        });
        for (const ticket of unassigned) {
          await recordActivity(tx, session, workspaceId, "ASSIGNMENT_CHANGED", ticket.id, "Unassigned after Membership was revoked");
        }
        await tx.notification.deleteMany({ where: { workspaceId, userId } });
      }
      await recordActivity(tx, session, workspaceId, role ? "ROLE_CHANGED" : "MEMBERSHIP_REVOKED", userId);
    });
  }

  transfer(session: StaffSession, recipientId: string) {
    return this.change(session, async (tx, workspaceId, role) => {
      if (role !== "OWNER") throw new ForbiddenException("Only the Owner can transfer ownership.");
      if (recipientId === session.userId) throw new BadRequestException("Choose another member.");
      const recipient = { userId_workspaceId: { userId: recipientId, workspaceId } };
      if (!(await tx.membership.findUnique({ where: recipient }))) throw new NotFoundException("Choose an existing member.");
      await tx.membership.update({ where: recipient, data: { role: "OWNER" } });
      await tx.membership.update({
        where: { userId_workspaceId: { userId: session.userId, workspaceId } },
        data: { role: "ADMIN" },
      });
      await recordActivity(tx, session, workspaceId, "OWNERSHIP_TRANSFERRED", recipientId);
    });
  }
}

@Controller("team")
@UseGuards(SessionGuard)
export class TeamController {
  constructor(@Inject(Team) private readonly team: Team, @Inject(Sessions) private readonly sessions: Sessions) {}

  @Get("members")
  async list(@Req() request: Request) {
    return this.team.list(await this.sessions.require(request));
  }

  @Post("invitations")
  async invite(@Req() request: Request, @Body() body: { email?: unknown } | undefined) {
    const session = await this.sessions.require(request);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException("Enter a valid email address.");
    return this.team.invite(session, email);
  }

  @Post("invitations/accept")
  @HttpCode(200)
  async accept(@Req() request: Request, @Body() body: { token?: unknown } | undefined) {
    const session = await this.sessions.require(request);
    if (typeof body?.token !== "string" || !/^[\w-]{43}$/.test(body.token)) throw new BadRequestException("This invitation is invalid.");
    return this.team.accept(session, body.token);
  }

  @Patch("settings")
  async rename(@Req() request: Request, @Body() body: { name?: unknown } | undefined) {
    return this.team.rename(await this.sessions.require(request), workspaceName(body?.name));
  }

  @Patch("members/:id")
  @HttpCode(204)
  async update(@Req() request: Request, @Param("id") id: string, @Body() body: { role?: unknown } | undefined) {
    const session = await this.sessions.require(request);
    if (body?.role !== "ADMIN" && body?.role !== "AGENT") throw new BadRequestException("Choose an editable role.");
    await this.team.updateMember(session, workspaceRecordId(id), body.role);
  }

  @Delete("members/:id")
  @HttpCode(204)
  async revoke(@Req() request: Request, @Param("id") id: string) {
    await this.team.updateMember(await this.sessions.require(request), workspaceRecordId(id), null);
  }

  @Post("ownership")
  @HttpCode(204)
  async transfer(@Req() request: Request, @Body() body: { userId?: unknown } | undefined) {
    await this.team.transfer(await this.sessions.require(request), workspaceRecordId(body?.userId));
  }
}
