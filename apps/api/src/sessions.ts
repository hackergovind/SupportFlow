import { createHash, randomBytes } from "node:crypto";
import { ForbiddenException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { parse } from "cookie";
import type { Request, Response } from "express";
import { production, webOrigin } from "./config.js";
import { Database } from "./database.js";

const sessionCookie = production ? "__Host-supportflow_session" : "supportflow_session";
const sessionLifetimeMs = 8 * 60 * 60 * 1000;

export const privateCookie = {
  httpOnly: true,
  secure: production,
  sameSite: "lax",
  path: "/",
} as const;

export function opaqueToken() {
  return randomBytes(32).toString("base64url");
}

export function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function readCookie(request: Request, name: string) {
  return parse(request.headers.cookie ?? "")[name];
}

export function requireSameOrigin(request: Request) {
  if (request.get("origin") !== webOrigin) throw new ForbiddenException("Request origin is not allowed.");
}

@Injectable()
export class Sessions {
  constructor(@Inject(Database) private readonly db: Database) {}

  async issue(request: Request, response: Response, userId: string) {
    const previous = readCookie(request, sessionCookie);
    const token = opaqueToken();
    const expiresAt = new Date(Date.now() + sessionLifetimeMs);
    await this.db.$transaction(async tx => {
      await tx.session.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      if (previous) await tx.session.deleteMany({ where: { id: digest(previous) } });
      await tx.session.create({ data: { id: digest(token), userId, expiresAt } });
    });
    response.cookie(sessionCookie, token, { ...privateCookie, expires: expiresAt });
  }

  async require(request: Request) {
    const token = readCookie(request, sessionCookie);
    if (!token) throw new UnauthorizedException();
    const session = await this.db.session.findUnique({
      where: { id: digest(token), expiresAt: { gt: new Date() } },
      select: {
        id: true,
        userId: true,
        activeWorkspaceId: true,
        user: { select: { id: true, displayName: true } },
      },
    });
    if (!session) throw new UnauthorizedException();
    return session;
  }

  async revoke(request: Request, response: Response) {
    const token = readCookie(request, sessionCookie);
    if (token) await this.db.session.deleteMany({ where: { id: digest(token) } });
    response.clearCookie(sessionCookie, privateCookie);
  }
}
