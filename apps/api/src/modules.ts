import { Global, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AiProvider } from "./ai-provider.js";
import { AuthController, ManagedIdentity } from "./auth.js";
import { Database } from "./database.js";
import { Insights, InsightsController } from "./insights.js";
import { MutationOriginGuard, SessionGuard, Sessions } from "./sessions.js";
import { InvitationEmail, Team, TeamController } from "./team.js";
import { TicketAi, TicketAiController } from "./ticket-ai.js";
import { Tickets, TicketsController, WorkspaceDataController } from "./tickets.js";
import { Workspaces, WorkspacesController } from "./workspaces.js";

@Global()
@Module({ providers: [Database], exports: [Database] })
class DatabaseModule {}

@Global()
@Module({
  controllers: [AuthController],
  providers: [Sessions, SessionGuard, ManagedIdentity, { provide: APP_GUARD, useClass: MutationOriginGuard }],
  exports: [Sessions, SessionGuard],
})
class AuthModule {}

@Module({ controllers: [WorkspacesController], providers: [Workspaces], exports: [Workspaces] })
class WorkspaceModule {}

@Module({ imports: [WorkspaceModule], controllers: [TeamController], providers: [Team, InvitationEmail] })
class TeamModule {}

@Module({
  imports: [WorkspaceModule],
  controllers: [TicketsController, WorkspaceDataController],
  providers: [Tickets],
  exports: [Tickets],
})
class TicketsModule {}

@Module({ imports: [TicketsModule], controllers: [TicketAiController], providers: [AiProvider, TicketAi] })
class TicketAiModule {}

@Module({ imports: [TicketsModule, WorkspaceModule], controllers: [InsightsController], providers: [Insights] })
class InsightsModule {}

@Module({ imports: [DatabaseModule, AuthModule, WorkspaceModule, TeamModule, TicketsModule, TicketAiModule, InsightsModule] })
export class AppModule {}
