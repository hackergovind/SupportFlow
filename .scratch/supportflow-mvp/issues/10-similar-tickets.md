# 10: Suggest similar Tickets

**What to build:** Staff reviewing a Ticket see ranked suggestions for other Tickets in the same Workspace and can open a match to decide whether it concerns the same issue.

**Blocked by:** [04: Create and find Tickets](./04-ticket-intake-and-search.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] PostgreSQL full-text search ranks matches from Ticket subjects and descriptions.
- [ ] Suggestions exclude the current Ticket and Tickets from other Workspaces, even when their text matches closely.
- [ ] Staff can inspect a suggestion without modifying either Ticket. Similarity never merges Tickets automatically.
- [ ] The Ticket detail remains usable when there are no matches.

[SupportFlow MVP specification](../../../SPEC.md)
