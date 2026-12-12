# 05: Move Tickets through their lifecycle

**What to build:** Staff can see whether an issue is active, waiting, addressed, or finished. An explicit reopen action keeps follow-up work with its original Ticket.

**Blocked by:** [04: Create and find Tickets](./04-ticket-intake-and-search.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] Staff can start work on an open Ticket, mark it waiting on the Customer, and resume a waiting Ticket.
- [ ] Staff can resolve a Ticket that is in progress or waiting, then close the resolved Ticket.
- [ ] Reopening a resolved or closed Ticket returns it to open and preserves its history.
- [ ] The API rejects invalid transitions and leaves the saved status intact.
- [ ] Successful transitions appear in Ticket activity with the actor and time, and the Ticket list reflects the saved status.

[SupportFlow MVP specification](../../../SPEC.md)
