import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NextFunction, Request, Response } from "express";
import { AiProvider } from "./ai-provider.js";
import { AuthController, ManagedIdentity } from "./auth.js";
import { Database } from "./database.js";
import { InsightsController } from "./insights.js";
import { Sessions } from "./sessions.js";
import { InvitationEmail, Team, TeamController } from "./team.js";
import { TicketAi, TicketAiController } from "./ticket-ai.js";
import { Tickets, TicketsController, WorkspaceDataController } from "./tickets.js";
import { Workspaces, WorkspacesController } from "./workspaces.js";

@Module({
  controllers: [
    AuthController, WorkspacesController, TeamController, TicketsController, WorkspaceDataController,
    TicketAiController, InsightsController,
  ],
  providers: [Database, ManagedIdentity, Sessions, Workspaces, Team, InvitationEmail, Tickets, AiProvider, TicketAi],
})
class AppModule {}

const app = await NestFactory.create(AppModule);
app.setGlobalPrefix("api/v1");
app.use((_request: Request, response: Response, next: NextFunction) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 4000), process.env.API_HOST ?? "127.0.0.1");
