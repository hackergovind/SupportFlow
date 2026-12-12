# 12: Review the Audit history

**What to build:** Workspace Owners can trace the actions that affect access and support work. Ticket detail shows relevant activity alongside the conversation.

**Blocked by:** [03: Manage Memberships and transfer ownership](./03-membership-and-ownership.md), [05: Move Tickets through their lifecycle](./05-ticket-lifecycle.md), [06: Assign Tickets and notify Agents](./06-assignment-and-notification.md), [07: Record replies and Internal notes](./07-ticket-replies-and-notes.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] An Owner can review Membership and role changes, ownership transfers, Assignments, Ticket status changes, and recorded replies.
- [ ] Entries identify the actor, time, action, and affected record. Ticket activity shows the events relevant to that Ticket.
- [ ] Internal note bodies appear only in the staff conversation. Audit entries avoid unnecessary sensitive content.
- [ ] Direct API checks verify that another Workspace cannot retrieve this Audit history.

[SupportFlow MVP specification](../../../SPEC.md)
