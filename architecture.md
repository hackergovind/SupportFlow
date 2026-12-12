# SupportFlow — Architecture Document

**Document version:** 1.0  
**Status:** MVP architecture  
**Product type:** Multi-tenant AI customer-support SaaS  
**Primary stack:** Next.js, NestJS, PostgreSQL, Prisma

---

## 1. Product Overview

SupportFlow is an AI-assisted customer-support platform. It helps teams receive, organize, prioritize, investigate, and respond to customer complaints from one workspace.

The MVP focuses on five core capabilities:

1. Ticket management and conversation history.
2. AI ticket classification (category, priority, sentiment, and short summary).
3. AI-generated response drafts that require human approval.
4. Similar-ticket detection to surface possible duplicates.
5. Team dashboard and basic support analytics.

**Product principle:** AI assists support agents; it does not make irreversible customer-facing decisions. Replies are drafts until an authorized agent approves them.

### Confirmed MVP Decisions

These choices were confirmed during the design interview. They take precedence wherever the starting architecture presents alternatives or leaves a choice open.

#### Scope, identity, and access

- The MVP is an internal support workspace. Agents create tickets manually. The customer portal, inbound channel integrations, workspace-specific categories, and self-service workspace deletion are deferred.
- A **Workspace** is the tenant boundary for one support organization. **Customers** are people or organizations seeking support, not authenticated **Users**. Customer records belong to one workspace; the same person contacting two workspaces has separate records.
- A User may belong to multiple Workspaces through a Membership. The authenticated session carries the active workspace; the backend validates membership and derives tenant scope for every request.
- All workspace agents can view workspace tickets. Assignment indicates responsibility, not visibility. A ticket has one assignee at a time; reassignment is allowed and recorded.
- Use managed authentication while SupportFlow owns workspace roles and membership. An owner or admin invites an agent by email; the invitee signs in or creates an account to accept. Select the concrete identity vendor when deployment, pricing, and compliance requirements are known.
- Owners can transfer ownership to an existing member. Admins manage members, settings, and tickets. Other destructive owner actions must be specified before implementation.

#### Tickets and messages

- Agents, admins, and owners can record customer-visible replies. The MVP stores them in the ticket conversation and defers external delivery until a channel is implemented. AI drafts require explicit staff approval before becoming a recorded reply.
- Internal notes are staff-only messages with explicit visibility, enforced by the backend. Their bodies are kept in conversation history and are not duplicated in the audit log.
- `RESOLVED` means support considers the issue addressed; `CLOSED` means the conversation is finished. Staff can close resolved tickets and explicitly reopen closed tickets. Lifecycle changes are recorded.
- Use the fixed categories and priority values already listed in this document. Workspace-customized categories and labels are deferred.

#### AI behavior

- Save a ticket first, then run AI analysis asynchronously. The ticket remains usable while analysis is pending or failed.
- Invalid structured output fails the attempt and leaves ticket fields unchanged. Retries are explicit and bounded. Record attempt status and diagnostic metadata; display the latest successful analysis.
- AI category and priority are suggestions; human-selected ticket fields remain authoritative. AI replies remain drafts until explicitly approved. No automatic customer-facing action is allowed.
- Keep the AI provider abstraction; choose a concrete provider when operational requirements are known.

#### Audit, analytics, and data lifecycle

- Record membership and role changes, ownership transfers, assignments, ticket status changes, and customer-visible replies in the audit history.
- MVP metrics: total, open, and urgent/high-priority tickets; ticket volume by category over time; and current workload by assignee. Defer response-time and resolution-time metrics until definitions are agreed.
- Keep workspace data while the workspace is active. Before production, define the legal retention period and recovery window. After an approved deletion request, permanently delete workspace data once that window expires. The exact durations remain open pending legal and operational requirements.

## 2. Goals and Non-Goals

### MVP goals

- A company can create an organization workspace.
- Workspace admins can invite or create support agents.
- Agents can create, view, assign, update, and reply to tickets.
- New tickets can be analyzed by an LLM.
- Agents can review and edit suggested replies before sending.
- The system can show potentially similar tickets.
- All organization-owned data is isolated by `organizationId`.
- The app has useful dashboard metrics and an auditable activity history.

### Out of scope for the first MVP

- Fully autonomous ticket replies.
- Complex omnichannel integrations (WhatsApp, social media, live chat).
- Billing/subscriptions and usage-based invoicing.
- Advanced SLA escalation workflows.
- Multiple backend microservices.
- Custom model training.

These can be added after the core workflow is stable.

## 3. Users and Roles

| Role | Permissions |
|---|---|
| Owner | Full workspace access, settings, users, tickets, analytics |
| Admin | Manage agents, tickets, categories, workspace settings |
| Agent | View permitted tickets, reply, assign (if allowed), update status |
| Customer | Submit a ticket and view only their own tickets through a customer portal (optional MVP phase) |

Authorization must be enforced on the backend. Hiding a button in the frontend is not access control.

## 4. High-Level Architecture

```mermaid
flowchart TD
    C[Customer / Support Agent] --> FE[Next.js Web App]
    FE --> API[NestJS REST API]
    API --> AUTH[Authentication & Authorization]
    API --> DB[(PostgreSQL)]
    API --> TICKET[Ticket Module]
    TICKET --> AI[AI Orchestrator]
    AI --> LLM[LLM Provider]
    TICKET --> SIM[Similarity Service]
    SIM --> DB
    API --> ANALYTICS[Analytics Module]
    API --> NOTIFY[Notification Module]
    NOTIFY --> EMAIL[Email Provider]
    API --> AUDIT[Audit Log]
    AUDIT --> DB
```

### Main components

- **Next.js:** Dashboard, ticket views, customer-facing ticket form, frontend session handling.
- **NestJS:** REST API, business rules, authentication, tenant authorization, AI orchestration.
- **PostgreSQL:** Persistent application data.
- **Prisma:** Database access and schema migrations.
- **LLM provider adapter:** Calls the configured model and validates structured results.
- **Similarity service:** Finds related tickets. Start with PostgreSQL full-text search; add embeddings and `pgvector` later.
- **Email provider:** Optional notification delivery. Email replies and inbound email ingestion are later integrations.

Use a **modular monolith** for the MVP. Keep clear module boundaries inside one backend application. Do not introduce microservices until there is a demonstrated scaling or team-ownership need.

## 5. Suggested Repository Structure

```text
supportflow/
├── apps/
│   ├── web/                         # Next.js frontend
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── (auth)/
│   │   │   │   ├── (dashboard)/
│   │   │   │   │   ├── overview/
│   │   │   │   │   ├── tickets/
│   │   │   │   │   ├── team/
│   │   │   │   │   ├── analytics/
│   │   │   │   │   └── settings/
│   │   │   │   └── api/              # Only if Next.js needs BFF routes
│   │   │   ├── components/
│   │   │   ├── features/
│   │   │   │   ├── tickets/
│   │   │   │   ├── dashboard/
│   │   │   │   └── team/
│   │   │   ├── lib/
│   │   │   └── types/
│   │   └── package.json
│   │
│   └── api/                          # NestJS backend
│       ├── src/
│       │   ├── main.ts
│       │   ├── app.module.ts
│       │   ├── common/
│       │   │   ├── decorators/
│       │   │   ├── guards/
│       │   │   ├── filters/
│       │   │   ├── interceptors/
│       │   │   └── pipes/
│       │   ├── config/
│       │   ├── prisma/
│       │   ├── auth/
│       │   ├── organizations/
│       │   ├── users/
│       │   ├── tickets/
│       │   ├── messages/
│       │   ├── assignments/
│       │   ├── ai/
│       │   ├── similarity/
│       │   ├── analytics/
│       │   ├── notifications/
│       │   └── audit/
│       └── package.json
│
├── packages/
│   └── shared/                       # Shared DTO/types/constants if needed
├── docs/
│   ├── architecture.md
│   └── api.md
├── .env.example
├── package.json
└── README.md
```

Keep frontend and backend independently runnable. A monorepo tool such as pnpm workspaces can be introduced if it simplifies shared scripts and dependencies.

## 6. Core Backend Modules

| Module | Responsibility |
|---|---|
| AuthModule | Login, logout, session/token validation |
| OrganizationsModule | Workspace creation and membership |
| UsersModule | User profiles, roles, agent management |
| TicketsModule | Ticket lifecycle, search, filtering |
| MessagesModule | Customer and agent conversation messages |
| AssignmentsModule | Assign and reassign tickets |
| AiModule | Classification, summaries, reply drafts |
| SimilarityModule | Related/duplicate ticket suggestions |
| AnalyticsModule | Aggregated dashboard metrics |
| NotificationsModule | In-app/email notifications |
| AuditModule | Record important security and workflow events |
| PrismaModule | Shared Prisma client |

Each NestJS feature module should own its controllers, services, DTOs, and tests. Controllers should validate and route requests; services should implement business logic.

## 7. Ticket Lifecycle

```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> IN_PROGRESS
    OPEN --> WAITING_ON_CUSTOMER
    IN_PROGRESS --> WAITING_ON_CUSTOMER
    WAITING_ON_CUSTOMER --> IN_PROGRESS
    IN_PROGRESS --> RESOLVED
    WAITING_ON_CUSTOMER --> RESOLVED
    RESOLVED --> CLOSED
    RESOLVED --> OPEN: Reopen
    CLOSED --> [*]
```

Suggested priority values:

- `LOW`
- `MEDIUM`
- `HIGH`
- `URGENT`

Suggested categories:

- `BILLING`
- `TECHNICAL`
- `ACCOUNT`
- `REFUND`
- `DELIVERY`
- `GENERAL`
- `OTHER`

Use enums or controlled lookup tables rather than accepting arbitrary priority/status strings.

## 8. AI Processing Design

### 8.1 Ticket analysis

When a ticket is created:

1. Validate and persist the ticket first.
2. Mark AI analysis as `PENDING`.
3. Send the ticket text to the AI service.
4. Request a strict structured response.
5. Validate the response against a schema.
6. Persist the analysis and mark it `COMPLETED` or `FAILED`.
7. Display the result to the agent.

The ticket must remain usable if the AI provider is unavailable.

### 8.2 Example analysis response

```json
{
  "category": "BILLING",
  "priority": "HIGH",
  "sentiment": "FRUSTRATED",
  "summary": "Customer reports a successful payment but an inactive subscription.",
  "reason": "The customer reports payment trouble and repeated unsuccessful support attempts.",
  "confidence": 0.91
}
```

The confidence value is the model's self-reported estimate, not a statistically calibrated probability. Do not present it as guaranteed accuracy.

### 8.3 Reply generation

The reply generator should receive:

- Ticket subject and description.
- Relevant conversation history.
- Approved company support policies or knowledge-base snippets, if available.
- Desired tone and language.

It should return a draft, not send a message. The agent can edit, approve, or discard it.

### 8.4 AI safety and reliability

- Treat ticket content as untrusted input. A customer may include prompt-injection instructions.
- System instructions must remain separate from customer content.
- Never let ticket text override system policy or request secrets.
- Do not expose API keys, internal prompts, other customers' tickets, or private notes.
- Do not invent refunds, payment status, delivery status, or account changes.
- Require a trusted backend integration to verify transactional facts.
- Set provider timeouts, retry limits, token limits, and per-organization usage limits.
- Store model name, prompt version, status, and timestamps for debugging.
- Avoid storing unnecessary sensitive customer information in AI logs.

### 8.5 AI provider abstraction

Create an interface such as `AiProvider` with methods:

- `classifyTicket(input)`
- `generateReply(input)`
- `createEmbedding(input)` (later)

Implement a provider adapter behind this interface. This avoids coupling business logic to one AI vendor and makes testing with a mock provider straightforward.

## 9. Duplicate / Similar Ticket Detection

### MVP approach

Start with PostgreSQL full-text search:

1. Combine ticket subject and description.
2. Normalize text and search for similar terms.
3. Restrict search to the same organization.
4. Exclude the current ticket and optionally closed tickets.
5. Return a ranked list of possible matches.
6. Let the agent confirm whether tickets are duplicates.

### Later improvement

Add embeddings and PostgreSQL `pgvector`:

1. Generate an embedding for each ticket.
2. Store it with the ticket or in a related table.
3. Search nearest vectors within the same organization.
4. Apply a configurable similarity threshold.
5. Show matches as suggestions only.

Do not automatically merge tickets based only on an AI similarity score.

## 10. Database Design

All organization-owned records must include `organizationId` directly or be reachable through a relationship that is checked on every query.

### Main entities

| Entity | Important fields |
|---|---|
| Organization | id, name, slug, createdAt |
| User | id, name, email, passwordHash / authSubject, createdAt |
| Membership | id, organizationId, userId, role |
| Ticket | id, organizationId, customerId, subject, description, status, priority, category, assignedToId, createdAt, updatedAt |
| TicketMessage | id, organizationId, ticketId, authorId, body, visibility, createdAt |
| AiAnalysis | id, organizationId, ticketId, provider, model, promptVersion, category, priority, sentiment, summary, confidence, status, createdAt |
| TicketRelation | id, organizationId, sourceTicketId, relatedTicketId, relationType, createdAt |
| AuditLog | id, organizationId, actorId, action, entityType, entityId, metadata, createdAt |
| Notification | id, organizationId, userId, type, payload, readAt, createdAt |

### Relationship overview

```mermaid
erDiagram
    ORGANIZATION ||--o{ MEMBERSHIP : has
    USER ||--o{ MEMBERSHIP : joins
    ORGANIZATION ||--o{ TICKET : owns
    USER ||--o{ TICKET : submits
    USER ||--o{ TICKET : assigned_to
    TICKET ||--o{ TICKET_MESSAGE : contains
    TICKET ||--o{ AI_ANALYSIS : analyzed_by
    TICKET ||--o{ TICKET_RELATION : related
    ORGANIZATION ||--o{ AUDIT_LOG : records
```

### Database rules

- Use UUIDs for primary identifiers.
- Add indexes for `organizationId`, `status`, `priority`, `assignedToId`, and `createdAt`.
- Add a unique constraint on membership `(organizationId, userId)`.
- Add suitable unique constraints for organization slug and user email.
- Use transactions for operations that update multiple related records.
- Use soft deletion only where there is a clear recovery or retention requirement.
- Define a data retention and deletion policy before production launch.

## 11. API Design

Base path: `/api/v1`

### Authentication and workspace

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/login` | Sign in |
| POST | `/auth/logout` | Sign out |
| GET | `/auth/me` | Current user |
| POST | `/organizations` | Create workspace |
| GET | `/organizations/current` | Current workspace |
| GET | `/organizations/members` | List members |
| POST | `/organizations/invitations` | Invite member |

#### Tickets and messages

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/tickets` | Create ticket |
| GET | `/tickets` | List/filter tickets |
| GET | `/tickets/:id` | Ticket details |
| PATCH | `/tickets/:id` | Update ticket |
| POST | `/tickets/:id/messages` | Add reply/message |
| POST | `/tickets/:id/assign` | Assign agent |
| POST | `/tickets/:id/resolve` | Resolve ticket |
| POST | `/tickets/:id/reopen` | Reopen ticket |

### AI and similarity

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/tickets/:id/ai-analysis` | Request/retry analysis |
| GET | `/tickets/:id/ai-analysis` | Get latest analysis |
| POST | `/tickets/:id/reply-draft` | Generate reply draft |
| GET | `/tickets/:id/similar` | Find similar tickets |

### Analytics

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/analytics/overview` | Summary metrics |
| GET | `/analytics/ticket-trends` | Ticket volume over time |
| GET | `/analytics/agents` | Agent workload/performance |

Every endpoint that reads or changes organization data must derive the active organization from the authenticated user's validated membership, not blindly trust an `organizationId` supplied by the browser.

## 12. Example Ticket Creation Flow

```mermaid
sequenceDiagram
    participant U as User
    participant W as Next.js
    participant A as NestJS API
    participant D as PostgreSQL
    participant AI as AI Provider

    U->>W: Submit ticket
    W->>A: POST /api/v1/tickets
    A->>A: Authenticate and authorize
    A->>D: Save ticket
    D-->>A: Ticket ID
    A-->>W: Ticket created
    A->>AI: Analyze ticket
    AI-->>A: Structured analysis
    A->>A: Validate AI output
    A->>D: Save analysis
    W->>A: GET ticket details
    A->>D: Read ticket and analysis
    D-->>A: Ticket data
    A-->>W: Ticket + AI insights
    W-->>U: Display ticket
```

For the first version, AI analysis may run synchronously after ticket persistence if response times are acceptable. Prefer a background job queue when processing becomes slow or needs reliable retries. Never lose the ticket if AI processing fails.

## 13. Frontend Pages

### Public/auth pages

- `/login`
- `/signup`
- `/forgot-password`

### Workspace pages

- `/dashboard`
- `/tickets`
- `/tickets/new`
- `/tickets/[ticketId]`
- `/team`
- `/analytics`
- `/settings/general`
- `/settings/members`

### Ticket details layout

Recommended sections:

- Ticket title, status, priority, category.
- Customer information.
- Conversation timeline.
- AI analysis panel.
- Similar tickets panel.
- Reply editor with AI draft action.
- Assignment and activity history.

### Dashboard metrics

- Total tickets.
- Open tickets.
- Urgent/high-priority tickets.
- Resolved tickets.
- Average first response time.
- Average resolution time.
- Ticket volume by category.
- Agent workload.

Clearly label metric definitions and time ranges. Do not show fabricated analytics in production.

## 14. Authentication and Security

Security is a core requirement because multiple companies share the same application.

### Authentication

Choose one approach for the MVP:

- Managed authentication provider, or
- Secure server-side session authentication.

If using password authentication, hash passwords with Argon2id or an appropriately configured password-hashing algorithm. Never store plaintext passwords.

### Authorization

- Use NestJS guards and role/permission checks.
- Validate organization membership for every request.
- Scope every database query by organization.
- Verify that a ticket belongs to the active organization before reading or updating it.
- Restrict private/internal notes to agents and admins.
- Add rate limits to login, ticket creation, and AI endpoints.

### Application security

- Validate DTOs on the backend.
- Use parameterized ORM queries.
- Configure CORS for known frontend origins.
- Use secure, HTTP-only cookies if using cookie sessions.
- Apply CSRF protection where cookie-based authentication requires it.
- Add security headers.
- Keep secrets in environment variables or a secret manager.
- Redact sensitive information from logs.
- Audit role changes, assignments, ticket status changes, and reply sending.
- Back up the database and test restoration.

### Multi-tenant isolation

For every organization-owned query, enforce a tenant scope. Add automated tests proving that a user from Organization A cannot read or modify Organization B's tickets, messages, analytics, or files.

Consider PostgreSQL row-level security as an additional defense after the application-level tenant model is tested.

## 15. Notifications and Email

MVP:

- In-app notification when a ticket is assigned.
- In-app notification when a customer replies.
- Optional email notification for assignment and updates.

Later:

- Inbound email-to-ticket integration.
- Outbound email replies.
- Delivery status and bounce handling.
- Notification preferences.

Use a notification adapter so the application is not tightly coupled to one email vendor.

## 16. Background Jobs and Reliability

A queue is not mandatory on day one. Add Redis + BullMQ when AI processing, email, or analytics tasks need background execution.

Potential jobs:

- `ANALYZE_TICKET`
- `GENERATE_REPLY_DRAFT`
- `FIND_SIMILAR_TICKETS`
- `SEND_NOTIFICATION`
- `RECALCULATE_ANALYTICS`

Reliability requirements:

- Retry transient failures with bounded exponential backoff.
- Do not retry invalid requests indefinitely.
- Make jobs idempotent where possible.
- Record job status and failure reason.
- Avoid duplicate customer replies on retry.
- Use idempotency keys for externally triggered actions.

## 17. Testing Strategy

### Unit tests

- Ticket status transitions.
- Priority and category validation.
- Role and permission rules.
- Tenant-scoped query services.
- AI output schema validation.
- Similarity ranking logic.

### Integration tests

- Ticket creation and retrieval.
- Agent assignment.
- Message creation.
- AI provider failure handling.
- Organization isolation.
- Database constraints.

### End-to-end tests

1. Admin creates a workspace.
2. Admin adds an agent.
3. Agent creates a ticket.
4. AI analysis is generated.
5. Agent reviews and edits a reply.
6. Agent sends the reply.
7. Agent resolves the ticket.
8. Another organization cannot access that ticket.

### Quality gates

- TypeScript build passes.
- Lint passes.
- Database migrations apply cleanly.
- Critical API tests pass.
- No secrets are committed.
- Production build succeeds.

## 18. Deployment Architecture

Suggested deployment layout:

- Next.js frontend: Vercel or another Node-compatible host.
- NestJS API: Render, Railway, Fly.io, or another Node-compatible host.
- PostgreSQL: managed PostgreSQL provider.
- Redis: managed Redis provider, only when queue processing is introduced.
- AI: configured external provider or local model endpoint.

Use separate development and production environments. Configure environment variables independently.

### Example environment variables

```env
# API
NODE_ENV=development
PORT=4000
WEB_ORIGIN=http://localhost:3000
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/supportflow
SESSION_SECRET=replace-with-a-long-random-secret

# AI
AI_PROVIDER=your-provider
AI_API_KEY=replace-me
AI_MODEL=your-selected-model

# Optional background jobs
REDIS_URL=
```

Never commit a real `.env` file. Commit `.env.example` with placeholders only.

## 19. Implementation Milestones

| Milestone | Deliverable |
|---|---|
| 1. Foundation | Monorepo, frontend, backend, database connection |
| 2. Identity | Login, workspace, roles and membership |
| 3. Ticket core | Create/list/detail/update tickets |
| 4. Conversation | Messages, replies and assignment |
| 5. AI analysis | Classification, priority, sentiment and summary |
| 6. AI drafting | Suggested reply with agent approval |
| 7. Similar tickets | Full-text search and related-ticket UI |
| 8. Dashboard | Real metrics and basic analytics |
| 9. Hardening | Tenant isolation, validation, tests and audit logs |
| 10. Release | Deployment, seed demo data and README |

Build in this order. Do not start with advanced analytics or integrations before the ticket lifecycle works end to end.

## 20. MVP Acceptance Criteria

The MVP is ready for demonstration when:

- [ ] A user can sign in and access their workspace.
- [ ] Admin can manage workspace members.
- [ ] An agent can create and update tickets.
- [ ] Tickets have valid status, priority, and category values.
- [ ] AI analysis returns validated structured data.
- [ ] AI failure does not prevent ticket creation or viewing.
- [ ] AI replies are drafts and require human approval.
- [ ] Similar tickets are suggested within the same organization.
- [ ] Dashboard numbers come from actual database records.
- [ ] Organization A cannot access Organization B's data.
- [ ] Important actions are recorded in an audit log.
- [ ] The app is deployed and the demo flow works.

## 21. Three-Minute Demo Script

**0:00–0:30 — The problem**  
Show a busy support inbox and explain how manual sorting slows down support teams.

**0:30–1:00 — Create a ticket**  
Submit a realistic billing or account complaint.

**1:00–1:40 — AI analysis**  
Show category, priority, sentiment, summary, and reasoning.

**1:40–2:10 — Similar tickets**  
Show related complaints and explain how agents can identify a wider issue.

**2:10–2:40 — AI reply draft**  
Generate a response, edit it, approve it, and send it through the demo workflow.

**2:40–3:00 — Team dashboard**  
Show ticket status, workload, and real analytics.

Use seeded demo data, but label it as demo data. Do not imply that a simulated integration is a live integration.

## 22. Key Product Decisions

1. **Human approval:** No automatic external replies in the MVP.
2. **Tenant isolation:** Organization scoping is mandatory from the first database query.
3. **Modular monolith:** One NestJS backend with clear feature modules.
4. **AI abstraction:** Provider adapter allows changing model vendors.
5. **Graceful failure:** Tickets continue to work even when AI is unavailable.
6. **Incremental similarity:** Full-text search first; embeddings later.
7. **Real metrics:** Dashboard figures must be calculated from actual records.

---

## Official Technical References

- [NestJS documentation](https://docs.nestjs.com/)
- [NestJS modules](https://docs.nestjs.com/modules)
- [NestJS security](https://docs.nestjs.com/security/authentication)
- [Prisma ORM with NestJS](https://www.prisma.io/docs/guides/frameworks/nestjs)
- [Next.js documentation](https://nextjs.org/docs)

**Architecture note:** This document defines a practical starting architecture, not a claim that every optional component must be built in the MVP. Keep the first release small, secure, testable, and demonstrably functional.