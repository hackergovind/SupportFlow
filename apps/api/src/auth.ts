import {
  Controller, Get, HttpCode, Inject, Injectable, Logger, Post, Req, Res,
  ServiceUnavailableException, UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import * as oidc from "openid-client";
import { production, webOrigin } from "./config.js";
import { Database } from "./database.js";
import { limitRoute } from "./rate-limit.js";
import { digest, opaqueToken, privateCookie, readCookie, SessionGuard, Sessions } from "./sessions.js";

const attemptCookie = production ? "__Host-supportflow_oidc" : "supportflow_oidc";
const callbackUrl = new URL("/api/v1/auth/callback", webOrigin);
const attemptLifetimeMs = 10 * 60 * 1000;

@Injectable()
export class ManagedIdentity {
  private client?: Promise<oidc.Configuration>;

  getClient() {
    const { OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET } = process.env;
    if (!OIDC_ISSUER || !OIDC_CLIENT_ID || !OIDC_CLIENT_SECRET) {
      throw new ServiceUnavailableException("Managed sign-in is not configured.");
    }
    const issuer = new URL(OIDC_ISSUER);
    const loopbackTest = process.env.NODE_ENV === "test" &&
      issuer.protocol === "http:" && issuer.hostname === "127.0.0.1";
    this.client ??= oidc.discovery(issuer, OIDC_CLIENT_ID, undefined, oidc.ClientSecretBasic(OIDC_CLIENT_SECRET), {
      execute: loopbackTest
        ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
        : [oidc.enableNonRepudiationChecks],
    }).catch(() => {
      this.client = undefined;
      throw new ServiceUnavailableException("Managed sign-in is temporarily unavailable.");
    });
    return this.client;
  }
}

@Controller("auth")
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(ManagedIdentity) private readonly identity: ManagedIdentity,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  @Get("login")
  async login(@Req() request: Request, @Res() response: Response) {
    limitRoute("sign-in:" + request.socket.remoteAddress, 120);
    const client = await this.identity.getClient();
    const token = opaqueToken();
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const previous = readCookie(request, attemptCookie);
    await this.db.$transaction(async tx => {
      await tx.oidcAttempt.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      if (previous) await tx.oidcAttempt.deleteMany({ where: { id: digest(previous) } });
      await tx.oidcAttempt.create({
        data: { id: digest(token), verifier, state, nonce, expiresAt: new Date(Date.now() + attemptLifetimeMs) },
      });
    });
    response.cookie(attemptCookie, token, { ...privateCookie, maxAge: attemptLifetimeMs });
    const url = oidc.buildAuthorizationUrl(client, {
      redirect_uri: callbackUrl.href,
      scope: "openid profile email",
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      state,
      nonce,
    });
    response.redirect(url.href);
  }

  @Get("callback")
  async callback(@Req() request: Request, @Res() response: Response) {
    response.clearCookie(attemptCookie, privateCookie);
    const token = readCookie(request, attemptCookie);
    const failure = new URL("/?signIn=failed", webOrigin).href;
    if (!token) return response.redirect(failure);

    try {
      const where = { id: digest(token), expiresAt: { gt: new Date() } };
      const attempt = await this.db.oidcAttempt.findUnique({ where });
      if (!attempt || (await this.db.oidcAttempt.deleteMany({ where })).count !== 1) {
        return response.redirect(failure);
      }
      const currentUrl = new URL(callbackUrl);
      currentUrl.search = new URL(request.originalUrl, webOrigin).search;
      const tokens = await oidc.authorizationCodeGrant(await this.identity.getClient(), currentUrl, {
        pkceCodeVerifier: attempt.verifier,
        expectedState: attempt.state,
        expectedNonce: attempt.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims?.sub) return response.redirect(failure);
      const identity = { issuer: claims.iss, subject: claims.sub };
      const profileName = typeof claims.name === "string" ? claims.name.trim().slice(0, 100) : "";
      const verifiedEmail = claims.email_verified === true && typeof claims.email === "string"
        ? claims.email.trim().toLowerCase()
        : null;
      const user = await this.db.user.upsert({
        where: { issuer_subject: identity },
        create: { ...identity, verifiedEmail, displayName: profileName || "SupportFlow User" },
        update: { verifiedEmail, ...(profileName ? { displayName: profileName } : {}) },
      });
      await this.sessions.issue(request, response, user.id);
      return response.redirect(new URL("/", webOrigin).href);
    } catch (error) {
      this.logger.warn(`Managed sign-in callback failed (${error instanceof Error ? error.name : "unknown error"}).`);
      return response.redirect(failure);
    }
  }

  @Get("me")
  @UseGuards(SessionGuard)
  async me(@Req() request: Request) {
    return (await this.sessions.require(request)).user;
  }

  @Post("logout")
  @HttpCode(204)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.sessions.revoke(request, response);
  }
}
