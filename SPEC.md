# SupportFlow MVP specification

## Problem Statement

Support teams need one place to capture customer issues, decide what to work on, and see who is responsible. When conversation history and handoffs are scattered, agents repeat work, related reports are harder to spot, and managers struggle to see where the backlog is building. AI can help agents triage tickets and draft replies, provided staff control the ticket fields and approve the text that becomes part of the conversation. Organizations sharing the application need confidence that their customers, tickets, and activity remain private to their Workspace.

## Solution

Build an internal support Workspace where staff manually create and manage Tickets for Customers, track Assignments and status, and keep customer-visible replies separate from Internal notes. SupportFlow analyzes new Tickets in the background, suggests similar Tickets, and generates reply drafts that authorized staff can edit, approve, or discard. Approved replies are recorded in the conversation. Customer access and external reply delivery are deferred. Workspace staff get a dashboard built from actual Ticket records and an Audit history of important actions.

## User Stories

1. As a support lead, I want to create a Workspace, so that my team has a place to track its support work.
2. As a User, I want to sign in with managed authentication, so that I can access my Workspaces with a single account.
3. As a User with multiple Memberships, I want to switch Workspaces, so that I can work with different teams from the same account.
4. As a User with multiple Memberships, I want my role evaluated in the active Workspace, so that my permissions reflect the team I am working with.
5. As an Admin, I want to invite an Agent by email, so that I can onboard them without creating credentials on their behalf.
6. As an invitee, I want to sign in or create an account and accept my invitation, so that I can join the intended Workspace.
7. As an Admin, I want to view and manage Workspace Memberships, so that staff access reflects who is on my team.
8. As an Owner, I want to transfer ownership to another existing member, so that the Workspace can continue under new leadership.
9. As an Owner, I want Workspace settings and data isolated from other Workspaces, so that another organization cannot access our information.
10. As an Agent, I want to create a Ticket manually for a Customer, so that an issue reported outside SupportFlow still enters our workflow.
11. As an Agent, I want to associate a Ticket with a Customer record from my Workspace, so that I know whose issue I am handling.
12. As an Agent, I want to see all Tickets in my active Workspace, so that I can help with the backlog and cover for teammates.
13. As an Agent, I want to search and filter Tickets by status, category, priority, or assignee, so that I can find work that needs attention.
14. As an Agent, I want one Ticket view with the issue, Customer, conversation, Assignment, and activity, so that I can pick up work with context.
15. As an Agent, I want to update a Ticket using the agreed priority and category lists, so that the team sorts its work consistently.
16. As an Agent, I want to assign a Ticket to one teammate or reassign it as needed, so that responsibility is clear.
17. As an Agent, I want an in-app notification when I receive an Assignment, so that I know I have work to pick up.
18. As an Agent, I want to mark a Ticket in progress, so that my team can see someone is working on it.
19. As an Agent, I want to mark a Ticket waiting on the Customer, so that teammates can distinguish it from active investigation.
20. As an Agent, I want to resume work on a waiting Ticket, so that I can act on new information received outside SupportFlow.
21. As an Agent, I want to resolve an addressed issue and close its finished conversation, so that the Ticket records both milestones.
22. As an Agent, I want to explicitly reopen a resolved or closed Ticket, so that follow-up work stays with its history.
23. As an Agent, I want to leave an Internal note, so that other staff can see useful context reserved for the team.
24. As an Agent, I want to record a customer-visible reply in a Ticket, so that its conversation history contains the approved response.
25. As an Agent, I want the interface to say when a reply is recorded, so that I know whether SupportFlow delivered it to the Customer.
26. As an Agent, I want Ticket creation to finish while analysis is pending, so that provider latency never blocks intake.
27. As an Agent, I want to see the suggested category, priority, sentiment, and summary, so that I can triage a Ticket faster.
28. As an Agent, I want to accept or override AI category and priority suggestions, so that the Ticket reflects my judgment.
29. As an Agent, I want to keep working when analysis fails and request a retry, so that an AI outage does not stop support work.
30. As an Agent, I want to see the latest successful analysis after a retry, so that I can use the available result even if a subsequent attempt fails.
31. As an Agent, I want to request an AI reply draft using relevant conversation context, so that I can start from a useful suggestion.
32. As an Agent, I want to review, edit, approve, or discard a draft, so that I control what enters the conversation as a customer-visible reply.
33. As an Agent, I want drafts to avoid unverified statements about refunds, payments, deliveries, or account changes, so that I do not rely on unsupported claims.
34. As an Agent, I want ranked similar Ticket suggestions from my Workspace, so that I can spot repeat reports without a search across other organizations.
35. As an Agent, I want to decide whether a suggested match is a duplicate, so that two separate issues are never merged automatically.
36. As a support lead, I want total, open, and high-priority or urgent Ticket counts, so that I understand the size and urgency of the workload.
37. As a support lead, I want Ticket volume over time by category, so that I can see what kinds of issues are becoming more common.
38. As a support lead, I want current workload grouped by assignee, so that I can rebalance work when needed.
39. As a support lead, I want dashboard metrics to show their definitions and time windows, so that I can interpret the numbers consistently.
40. As a Workspace Owner, I want an Audit history for Membership and role changes, ownership transfers, Assignments, status changes, and recorded replies, so that I can trace who acted and when.
41. As an Agent, I want Internal note bodies kept in the conversation, so that the Audit history does not create an extra copy of sensitive text.
42. As an operator, I want to inspect the result and diagnostic metadata of analysis attempts, so that I can investigate provider failures without keeping unnecessary customer text in logs.
43. As an operator, I want a manual process for approved Workspace deletion requests, so that I can honor the agreed recovery window and permanently remove the data afterward.
44. As a demo participant, I want labeled demo records and real dashboard counts, so that I can evaluate the workflow and understand what is simulated.

## Implementation Decisions

- **Application shape.** Use Next.js for the internal staff interface and a single NestJS backend organized by feature. Store application data in PostgreSQL and manage data access and migrations with Prisma. Use REST for application operations. The backend owns workflow rules and authorization.
- **Identity and Membership.** Use managed authentication and keep Workspace Memberships and roles in SupportFlow. Support email invitations, acceptance after sign-in or account creation, and an explicit active Workspace in the authenticated session. Validate the active Membership on every scoped request. An Owner or Admin manages Memberships and settings. Only an Owner can transfer ownership, and the recipient must be an existing member. Additional destructive Owner actions remain to be defined.
- **Workspace isolation.** Scope reads, writes, notifications, search, AI context, and analytics to the verified Workspace. Check that related records belong to that same Workspace. A Customer is separate from a User and belongs to one Workspace. A single User may hold one Membership per Workspace, with a role for each. Assignment points to eligible staff in the Ticket’s Workspace. PostgreSQL row-level security remains a possible additional control.
- **Tickets and Assignments.** Staff create Tickets manually with a Customer, subject, and description. Provide list, filter, detail, and update operations. A Ticket can be unassigned or have one assignee. Allow reassignment, preserve staff access regardless of Assignment, record Assignment changes, and notify the new assignee in-app.
- **Lifecycle.** New Tickets start open. Staff can move open Tickets to in progress or waiting on the Customer, resume waiting Tickets, resolve Tickets that are in progress or waiting, and close resolved Tickets. Explicitly reopening a resolved or closed Ticket returns it to open, following the existing reopen transition. The backend enforces valid transitions and records each change in the Audit history.
- **Controlled values.** Use the agreed priorities of low, medium, high, and urgent. Use the fixed categories of billing, technical, account, refund, delivery, general, and other. Validate these values on write. Use the Ticket’s human-selected fields for the dashboard and workflow.
- **Conversation and approval.** Keep a chronological conversation with explicit message visibility. An Agent, Admin, or Owner can record a customer-visible reply or add an Internal note within their Workspace. The backend enforces staff-only visibility on Internal notes. An AI reply draft becomes a reply only after an authorized staff member explicitly approves the final text. The interface describes the outcome as recording a reply. The approval action must avoid duplicate replies if retried.
- **Ticket analysis.** Save the Ticket before making any model call and return it without waiting on analysis. Show the analysis attempt as pending, completed, or failed independently of Ticket status. Validate structured output and fail attempts that return unknown or malformed values. Agents can request explicit, bounded retries. Keep previous attempts and display the latest successful result alongside the current attempt state. Human action controls changes to Ticket category and priority.
- **AI inputs and limits.** Use a provider adapter for analysis and drafts. Limit draft context to eligible content from the active Workspace, such as the Ticket description, relevant customer conversation, and approved policy material if available. Keep Internal notes, secrets, and unrelated Ticket data out of draft context. Treat customer text as data, enforce time and usage limits, and avoid asserting transactional facts without a trusted source. A model’s self-reported confidence, if shown, is an uncalibrated estimate. Keep provider, model, prompt version, status, and timestamp metadata without unnecessary sensitive logs.
- **Similar Tickets.** Rank candidates using PostgreSQL full-text search over Ticket subject and description. Restrict matches to the active Workspace and exclude the current Ticket. Present candidates as suggestions for staff judgment. Keep each Ticket intact.
- **Dashboard and Audit history.** Calculate total, open, and high-priority or urgent counts, category trends, and current workload by assignee from scoped records. Show the metric definitions and applicable time ranges. Record actor, time, and affected record for the agreed audited actions. Keep Internal note content in conversation history.
- **Delivery and operations.** Use separate development and production environments with managed database backups and a documented restore procedure. Keep Workspace data while the Workspace is active. Define required retention and the recovery window before production, then use a manual process for approved deletion requests. The background execution mechanism and concrete auth and AI vendors remain implementation choices.

## Testing Decisions

- **Primary seam.** Test at the public application boundary. Use the staff UI to cover the end-to-end workflow and the public REST API for direct authorization and Workspace isolation checks. Use representative records in an isolated test database and a deterministic AI provider in these scenarios.
- **Good tests assert observable behavior.** Check what a staff member can see or do, what an API caller receives, which state persists, and whether authorized activity appears in the Audit history. Avoid assertions about private methods, internal calls, specific queries, or the background job mechanism.
- **Identity and Workspace coverage.** Exercise sign-in, invitation acceptance, role-specific actions, and Workspace switching. Use two Workspaces to verify that callers cannot read or write another Workspace’s Tickets, messages, related records, analytics, or AI results. Verify that revoked Memberships cease to grant access and that Assignment does not determine visibility.
- **Ticket and conversation coverage.** Exercise manual intake, filtering, assignment and notification, allowed and rejected transitions, reopening, message visibility, edited draft approval, and discard. Check that a repeated approval cannot create a second reply and that the UI records replies without claiming delivery.
- **AI and similarity coverage.** Return success, delayed output, invalid structured output, and provider failure from the deterministic adapter. Verify immediate Ticket usability, bounded retry behavior, preservation of human-selected fields, and the latest successful analysis. Verify that similar results exclude the current Ticket and other Workspaces and remain suggestions.
- **Analytics and audit coverage.** Use known records in each Workspace to verify counts, trends, and workload. Check that agreed activity captures actor and time and that note bodies appear only in the conversation.
- **Prior art.** The architecture’s demo and acceptance scenarios are the starting point. No SupportFlow implementation or test suite was present in this workspace when the spec was prepared.

## Out of Scope

- Customer accounts or portal, public Ticket submission, inbound support channels, and outbound delivery of Ticket replies. Email invitations are part of staff onboarding.
- Autonomous replies, automatic merging of similar Tickets, cross-Workspace Customer identity, and custom AI training.
- Embedding search, workspace-specific categories or labels, advanced SLA automation, response-time and resolution-time reporting, billing, and subscriptions.
- Self-service Workspace deletion, external delivery tracking, and splitting the backend into microservices.

## Further Notes

- The architecture’s confirmed decisions and ADRs govern where earlier examples describe optional customer access, synchronous AI analysis, sending replies, or a terminal closed state.
- Before production, choose auth and AI vendors, define the retention and recovery durations, and document the manual Workspace deletion procedure. Additional destructive Owner actions require a separate product decision.
- Confirm metric state inclusion and reporting time windows during implementation. Show the selected definitions alongside the dashboard numbers.
- The demo should use labeled seed data and show manual intake, Ticket analysis, similar Tickets, an edited draft being approved and recorded, and real dashboard counts.
