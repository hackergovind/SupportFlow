# 09: Draft and approve replies with AI

**What to build:** Staff can request an AI draft for a Ticket, edit it, discard it, or explicitly approve the final text for recording. The existing conversation shows the approved reply.

**Blocked by:** [07: Record replies and Internal notes](./07-ticket-replies-and-notes.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] A draft can use the Ticket description, relevant customer conversation, and available approved policy material. Its context excludes Internal notes, unrelated Tickets, and other Workspace data.
- [ ] A generated draft stays separate from the conversation until an authorized staff member approves it. Discarding leaves the conversation intact.
- [ ] Approval records the edited text as one customer-visible reply. Repeating approval does not create a second reply.
- [ ] The interface reports that the reply was recorded. Provider failure leaves the Ticket and manual reply workflow usable.
- [ ] Use a deterministic provider to verify that draft generation respects its allowed context and that customer text cannot request secrets or trigger customer-facing actions.
- [ ] Drafts avoid claims about refunds, payments, deliveries, or account changes unless a trusted source verifies them.

[SupportFlow MVP specification](../../../SPEC.md)
