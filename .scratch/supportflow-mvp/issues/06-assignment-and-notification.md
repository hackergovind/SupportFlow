# 06: Assign Tickets and notify Agents

**What to build:** Staff choose who is responsible for a Ticket. The new assignee gets an in-app notification while Workspace staff retain access to the Ticket.

**Blocked by:** [02: Invite an Agent](./02-invite-an-agent.md), [04: Create and find Tickets](./04-ticket-intake-and-search.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] A Ticket can be unassigned or have one eligible staff assignee in its Workspace.
- [ ] Staff can assign and reassign a Ticket, and the Ticket detail and assignee filter reflect the current Assignment.
- [ ] The new assignee receives an in-app notification scoped to their Workspace.
- [ ] Other Workspace staff can still view the Ticket. The API rejects an assignee from another Workspace.
- [ ] Assignment activity records the actor, time, and changed Assignment.

[SupportFlow MVP specification](../../../SPEC.md)
