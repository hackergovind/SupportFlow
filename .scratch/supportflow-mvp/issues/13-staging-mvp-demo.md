# 13: Run the MVP demo in staging

**What to build:** A reviewer can sign in to a deployed staging environment and follow the entire staff workflow with labeled demo data.

**Blocked by:** [08: Analyze Tickets in the background](./08-background-ticket-analysis.md), [09: Draft and approve replies with AI](./09-human-approved-ai-replies.md), [10: Suggest similar Tickets](./10-similar-tickets.md), [11: View the Workspace dashboard](./11-workspace-dashboard.md), [12: Review the Audit history](./12-workspace-audit-history.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] Staging is separate from production and uses clearly labeled demo accounts and records.
- [ ] The demo covers manual Ticket intake, asynchronous analysis, similar Ticket suggestions, an edited AI draft approved and recorded, and dashboard counts derived from actual demo records.
- [ ] The demo shows Assignment or status activity in the Audit history and makes clear that recorded replies are not sent.
- [ ] The agreed UI workflow and direct API Workspace isolation checks pass against the release candidate. Deterministic AI covers the automated scenarios.

[SupportFlow MVP specification](../../../SPEC.md)
