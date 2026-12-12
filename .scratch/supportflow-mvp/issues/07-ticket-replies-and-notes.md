# 07: Record replies and Internal notes

**What to build:** Staff keep a chronological conversation that distinguishes customer-visible replies from Internal notes. SupportFlow records replies in the Ticket and reports that outcome in the interface.

**Blocked by:** [04: Create and find Tickets](./04-ticket-intake-and-search.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] An Agent, Admin, or Owner can record a customer-visible reply or add an Internal note.
- [ ] The conversation shows each message’s visibility, author, and time.
- [ ] Only authorized staff in the active Workspace can read Internal notes. Direct API checks cover access from another Workspace.
- [ ] The UI confirms that a reply was recorded. The MVP does not deliver it externally.
- [ ] Recorded replies create audit entries with actor and time. Internal note bodies stay in the conversation.

[SupportFlow MVP specification](../../../SPEC.md)
