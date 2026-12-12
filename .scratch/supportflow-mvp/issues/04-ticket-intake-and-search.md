# 04: Create and find Tickets

**What to build:** Staff record a Ticket for a Customer in the active Workspace, then find and update the Ticket in the staff interface.

**Blocked by:** [01: Sign in, create, and switch Workspaces](./01-workspace-sign-in.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] Staff can open a Ticket for a Workspace Customer with a subject and description and view the saved Ticket immediately. It starts open.
- [ ] A Customer record belongs to one Workspace and does not require a User account.
- [ ] Staff can search Tickets within the active Workspace and filter by status, category, or priority.
- [ ] Staff can edit category and priority. The API rejects values outside the fixed lists.
- [ ] Direct API reads and writes cannot expose another Workspace’s Tickets or associate its Customers.

[SupportFlow MVP specification](../../../SPEC.md)
