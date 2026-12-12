# 03: Manage Memberships and transfer ownership

**What to build:** Owners and Admins manage staff Memberships and Workspace settings. An Owner can transfer ownership to an existing member, and removed members lose access.

**Blocked by:** [02: Invite an Agent](./02-invite-an-agent.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] An Owner or Admin can view Memberships, manage permitted roles, revoke access, and update Workspace settings.
- [ ] An Owner can transfer ownership to another current member. The new Owner can perform Owner actions.
- [ ] An Admin or Agent cannot transfer ownership. A User without Membership cannot receive ownership.
- [ ] A revoked Membership stops granting access on the next request, including when the Workspace is still selected.
- [ ] Membership, role, and ownership changes record the actor, time, and affected record for Audit history.

[SupportFlow MVP specification](../../../SPEC.md)
