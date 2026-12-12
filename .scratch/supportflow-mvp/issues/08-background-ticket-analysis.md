# 08: Analyze Tickets in the background

**What to build:** Staff can use a Ticket as soon as it is saved. They can review analysis suggestions when available, request a retry, and decide whether to apply suggested values.

**Blocked by:** [04: Create and find Tickets](./04-ticket-intake-and-search.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] With a delayed AI provider, Ticket creation returns while analysis is pending and the Ticket remains usable.
- [ ] Staff see the latest successful analysis with category, priority, sentiment, and summary, alongside the current attempt state.
- [ ] Timeouts, provider failures, and invalid structured values produce a failed attempt without changing human-selected Ticket fields.
- [ ] Staff can request a bounded retry. A failed retry preserves the previous successful analysis, and a successful retry becomes the displayed result.
- [ ] Staff can accept or override category and priority suggestions. The system retains attempt status and diagnostic metadata without unnecessary customer text in logs.
- [ ] Verify success, delay, failure, and malformed results with a deterministic provider. Analysis results are scoped to the active Workspace.

[SupportFlow MVP specification](../../../SPEC.md)
